import bcrypt from 'bcrypt';
import { CreateParentDto } from '../../../domain/interfaces/dto/parent/CreateParentDto';
import { ManageParentRepo } from '../../../domain/interfaces/repositories/ManageParentRepo';
import { pool } from '../../database/dbConnection';
import { logger } from '../../logger';

export class ManageParentRepository implements ManageParentRepo {
  async register(
    createParentDto: CreateParentDto,
  ): Promise<{ parentId: number | null; error?: string }> {
    const client = await pool.connect();

    try {
      logger.info('Iniciando proceso de registro para padre/madre');
      await client.query('BEGIN');

      // Verificar si el email ya existe
      const emailCheck = await client.query(
        'SELECT 1 FROM padres WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [createParentDto.email],
      );

      if (emailCheck.rows.length > 0) {
        logger.warn(
          `Intento de registro fallido - Email ya existe: ${createParentDto.email}`,
        );
        await client.query('ROLLBACK');
        return { parentId: null, error: 'EMAIL_ALREADY_EXISTS' };
      }

      // Hash de la contraseña
      const hashedPassword = await bcrypt.hash(createParentDto.password, 10);

      // Insertar nuevo padre/madre
      const result = await client.query(
        `INSERT INTO padres (pin_login, email, password, full_name) 
                 VALUES ($1, $2, $3, $4) 
                 RETURNING parent_id`,
        [
          createParentDto.pinParent,
          createParentDto.email,
          hashedPassword,
          createParentDto.fullName,
        ],
      );

      const insertedId = result.rows[0]?.parent_id;

      if (!insertedId) {
        throw new Error('No se pudo obtener el ID del padre/madre insertado');
      }

      await client.query('COMMIT');
      logger.info(`Registro exitoso para parentId: ${insertedId}`);

      return { parentId: insertedId };
    } catch (error: any) {
      await client.query('ROLLBACK');

      // Manejo específico para violación de constraint único
      if (error.code === '23505') {
        // Código de error PostgreSQL para violación de unicidad
        logger.warn(
          `Intento de registro fallido - Email ya existe: ${createParentDto.email}`,
        );
        return {
          parentId: null,
          error:
            error.constraint === 'padres_email_key'
              ? 'EMAIL_ALREADY_EXISTS'
              : 'PIN_ALREADY_EXISTS',
        };
      }

      logger.error('Error registrando padre/madre:', error);
      return { parentId: null, error: 'DATABASE_ERROR' };
    } finally {
      client.release();
    }
  }

  async login(
    email: string,
    password: string,
  ): Promise<{
    parentId: number | null;
    childrenId: number | null;
    error?: string;
  }> {
    const client = await pool.connect();

    try {
      logger.info(`Iniciando proceso de login para email: ${email}`);
      await client.query('BEGIN');

      // 1. Verificar credenciales del padre/madre
      const parentQuery = await client.query(
        `SELECT parent_id, password FROM padres 
         WHERE LOWER(email) = LOWER($1)`,
        [email],
      );

      if (!parentQuery.rows.length) {
        logger.warn(`Intento de login fallido - Email no encontrado: ${email}`);
        await client.query('ROLLBACK');
        return { parentId: null, childrenId: null, error: 'EMAIL_NOT_EXIST' };
      }

      const parent = parentQuery.rows[0];
      const passwordMatch = await bcrypt.compare(password, parent.password);

      if (!passwordMatch) {
        logger.warn(
          `Intento de login fallido - Contraseña incorrecta para email: ${email}`,
        );
        await client.query('ROLLBACK');
        return {
          parentId: null,
          childrenId: null,
          error: 'PASSWORD_NOT_FOUND',
        };
      }

      // 2. Obtener el hijo asociado (asumiendo exactamente 1 hijo por padre)
      const childrenQuery = await client.query(
        `SELECT children_id FROM ninos 
         WHERE parent_id = $1 
         LIMIT 1`, // Aseguramos solo un resultado
        [parent.parent_id],
      );

      if (!childrenQuery.rows.length) {
        logger.error(
          `Padre encontrado pero sin niño asociado para parentId: ${parent.parent_id}`,
        );
        await client.query('ROLLBACK');
        return {
          parentId: null,
          childrenId: null,
          error: 'PARENT_NOT_FOUND',
        };
      }

      const childrenId = childrenQuery.rows[0].children_id;

      await client.query('COMMIT');
      logger.info(
        `Login exitoso para parentId: ${parent.parent_id} con childrenId: ${childrenId}`,
      );

      return {
        parentId: parent.parent_id,
        childrenId: childrenId,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error durante login para email ${email}:`, error);
      throw error;
    } finally {
      client.release();
    }
  }

  async registerGoogle(
    createParentDto: CreateParentDto,
    nameKid: string,
    ageKid: number,
  ): Promise<{ parentId: number | null; childrenId?: number; error?: string }> {
    return this.registerSocial(createParentDto, nameKid, ageKid, 'Google');
  }

  async registerApple(
    createParentDto: CreateParentDto,
    nameKid: string,
    ageKid: number,
  ): Promise<{ parentId: number | null; childrenId?: number; error?: string }> {
    return this.registerSocial(createParentDto, nameKid, ageKid, 'Apple');
  }

  private async registerSocial(
    createParentDto: CreateParentDto,
    nameKid: string,
    ageKid: number,
    provider: string,
  ): Promise<{ parentId: number | null; childrenId?: number; error?: string }> {
    const client = await pool.connect();

    try {
      logger.info(`Registro via ${provider} para padre/madre`);
      await client.query('BEGIN');

      // Verificar si el email ya existe
      const emailCheck = await client.query(
        'SELECT parent_id FROM padres WHERE LOWER(email) = LOWER($1) LIMIT 1 FOR UPDATE',
        [createParentDto.email],
      );

      if (emailCheck.rows.length > 0) {
        const parentId = emailCheck.rows[0].parent_id;
        const existingKid = await client.query(
          'SELECT children_id FROM ninos WHERE parent_id = $1 LIMIT 1',
          [parentId],
        );
        const kid = existingKid.rows.length
          ? existingKid
          : await client.query(
              'INSERT INTO ninos (full_name, age, parent_id) VALUES ($1, $2, $3) RETURNING children_id',
              [nameKid, ageKid, parentId],
            );
        const childrenId = kid.rows[0]?.children_id;
        if (!childrenId) {
          throw new Error('No se pudo registrar el perfil infantil');
        }
        await client.query('COMMIT');
        return { parentId, childrenId };
      }

      // Hash de una contraseña aleatoria para cumplir con el DTO
      const hashedPassword = await bcrypt.hash(createParentDto.password, 10);

      // Insertar nuevo padre/madre
      const result = await client.query(
        `INSERT INTO padres (pin_login, email, password, full_name) 
                 VALUES ($1, $2, $3, $4) 
                 RETURNING parent_id`,
        [
          createParentDto.pinParent,
          createParentDto.email,
          hashedPassword,
          createParentDto.fullName,
        ],
      );

      const insertedId = result.rows[0]?.parent_id;

      if (!insertedId) {
        throw new Error('No se pudo obtener el ID del padre/madre insertado');
      }

      const kid = await client.query(
        'INSERT INTO ninos (full_name, age, parent_id) VALUES ($1, $2, $3) RETURNING children_id',
        [nameKid, ageKid, insertedId],
      );
      const childrenId = kid.rows[0]?.children_id;
      if (!childrenId) {
        throw new Error('No se pudo registrar el perfil infantil');
      }
      await client.query('COMMIT');
      logger.info(`Registro exitoso desde ${provider} padre: ${insertedId}`);

      return { parentId: insertedId, childrenId };
    } catch (error: any) {
      await client.query('ROLLBACK');

      // Manejo específico para violación de constraint único
      if (error.code === '23505') {
        // Código de error PostgreSQL para violación de unicidad
        logger.warn(
          `Intento de registro fallido - Email ya existe: ${createParentDto.email}`,
        );
        return {
          parentId: null,
          error:
            error.constraint === 'padres_email_key'
              ? 'EMAIL_ALREADY_EXISTS'
              : 'PIN_ALREADY_EXISTS',
        };
      }

      logger.error('Error registrando padre/madre:', error);
      return { parentId: null, error: 'DATABASE_ERROR' };
    } finally {
      client.release();
    }
  }

  async loginGoogle(email: string): Promise<{
    parentId: number | null;
    childrenId: number | null;
    error?: string;
  }> {
    return this.loginSocial(email, 'Google');
  }

  async loginApple(email: string): Promise<{
    parentId: number | null;
    childrenId: number | null;
    error?: string;
  }> {
    return this.loginSocial(email, 'Apple');
  }

  private async loginSocial(
    email: string,
    provider: string,
  ): Promise<{
    parentId: number | null;
    childrenId: number | null;
    error?: string;
  }> {
    const client = await pool.connect();

    try {
      logger.info(`Iniciando proceso de login via ${provider} para email: ${email}`);
      await client.query('BEGIN');

      // 1. Verificar credenciales del padre/madre
      const parentQuery = await client.query(
        `SELECT parent_id FROM padres 
       WHERE LOWER(email) = LOWER($1)`,
        [email],
      );

      if (!parentQuery.rows.length) {
        logger.warn(`Intento de login fallido - Email no encontrado: ${email}`);
        await client.query('ROLLBACK');
        return { parentId: null, childrenId: null, error: 'EMAIL_NOT_EXIST' };
      }

      const parent = parentQuery.rows[0];

      // 2. Obtener el hijo asociado (asumiendo exactamente 1 hijo por padre)
      const childrenQuery = await client.query(
        `SELECT children_id FROM ninos 
       WHERE parent_id = $1 
       LIMIT 1`, // Aseguramos solo un resultado
        [parent.parent_id],
      );

      if (!childrenQuery.rows.length) {
        logger.error(
          `Padre encontrado pero sin niño asociado para parentId: ${parent.parent_id}`,
        );
        await client.query('ROLLBACK');
        return {
          parentId: null,
          childrenId: null,
          error: 'PARENT_NOT_FOUND',
        };
      }

      const childrenId = childrenQuery.rows[0].children_id;
      await client.query('COMMIT');
      logger.info(
        `Login exitoso via ${provider} para parentId: ${parent.parent_id} con childrenId: ${childrenId}`,
      );

      return {
        parentId: parent.parent_id,
        childrenId: childrenId,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error durante login via ${provider} email ${email}:`, error);
      throw error;
    } finally {
      client.release();
    }
  }

  async securityPin(
    pinSecurity: string,
    parentId: number,
  ): Promise<{
    isValid: boolean;
    parentInfo?: { fullName: string };
  }> {
    const client = await pool.connect();
    try {
      logger.info(`Verificando PIN para parentId: ${parentId}`);

      const result = await client.query(
        `SELECT parent_id, full_name FROM padres 
         WHERE pin_login = $1 AND parent_id = $2`,
        [pinSecurity, parentId],
      );

      if (result.rows.length > 0) {
        const parent = result.rows[0];
        logger.info(`PIN válido para parentId: ${parentId}`);
        return {
          isValid: true,
          parentInfo: {
            fullName: parent.full_name,
          },
        };
      }

      logger.warn(
        `PIN inválido o parentId no coincide para parentId: ${parentId}`,
      );
      return { isValid: false };
    } catch (error) {
      logger.error(`Error verificando PIN para parentId: ${parentId}`, error);
      throw error;
    } finally {
      client.release();
    }
  }

  async validEmail(email: string): Promise<boolean> {
    const client = await pool.connect();
    try {
      logger.info('Iniciando proceso de registro para padre/madre');
      await client.query('BEGIN');

      // Verificar si el email ya existe
      const emailCheck = await client.query(
        'SELECT 1 FROM padres WHERE LOWER(email) = LOWER($1) LIMIT 1',
        [email],
      );

      if (emailCheck.rows.length > 0) {
        await client.query('COMMIT');
        logger.warn(`Email encontrado correctamente: ${email}`);
        return true;
      } else {
        return false;
      }
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error verificando el email: ${email}`, error);
      throw error;
    } finally {
      client.release();
    }
  }

  async updatePassword(email: string, hashedPassword: string): Promise<void> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const result = await client.query(
        'UPDATE padres SET password = $1 WHERE LOWER(email) = LOWER($2)',
        [hashedPassword, email],
      );

      if (result.rowCount === 0) {
        throw new Error('No se encontró usuario para actualizar la contraseña');
      }

      await client.query('COMMIT');
      logger.info(`Contraseña actualizada para el email: ${email}`);
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error actualizando contraseña', error);
      throw error;
    } finally {
      client.release();
    }
  }

  async getPinByIdParent(idParent: number): Promise<string> {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await client.query(
        'SELECT pin_login FROM padres WHERE parent_id = $1',
        [idParent],
      );

      const row = result.rows[0];
      if (!row) {
        throw new Error(
          `No se encontró el PIN para el padre con ID ${idParent}`,
        );
      }
      return row.pin_login;
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(
        `Error obteniendo pin del usuario con ID: ${idParent}`,
        error,
      );
      throw error;
    } finally {
      client.release();
    }
  }

  async loginAdmin(
    email: string,
    password: string,
  ): Promise<{ parentId: number | null; error?: string }> {
    const client = await pool.connect();

    try {
      logger.info(`Iniciando proceso de loginAdmin para email: ${email}`);
      await client.query('BEGIN');

      // 1. Verificar credenciales del padre/madre y que sea admin
      const parentQuery = await client.query(
        `SELECT parent_id, password FROM padres 
         WHERE LOWER(email) = LOWER($1) AND isadmin = true`,
        [email],
      );

      if (!parentQuery.rows.length) {
        logger.warn(
          `Intento de login fallido - Email no encontrado o no es admin: ${email}`,
        );
        await client.query('ROLLBACK');
        return { parentId: null, error: 'EMAIL_NOT_ADMIN' };
      }

      const parent = parentQuery.rows[0];
      const passwordMatch = await bcrypt.compare(password, parent.password);

      if (!passwordMatch) {
        logger.warn(
          `Intento de login fallido - Contraseña incorrecta para email: ${email}`,
        );
        await client.query('ROLLBACK');
        return {
          parentId: null,
          error: 'PASSWORD_NOT_FOUND',
        };
      }

      await client.query('COMMIT');
      logger.info(`Login admin exitoso para parentId: ${parent.parent_id}`);
      return { parentId: parent.parent_id };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error durante loginAdmin para email ${email}:`, error);
      return { parentId: null, error: 'DATABASE_ERROR' };
    } finally {
      client.release();
    }
  }

  async isParentAdmin(parentId: number): Promise<{ isAdmin: boolean }> {
    const client = await pool.connect();

    try {
      logger.info(`Verificando si parentId ${parentId} es admin`);

      const result = await client.query(
        `SELECT isadmin 
       FROM padres 
       WHERE parent_id = $1
       LIMIT 1`,
        [parentId],
      );

      if (!result.rows.length) {
        logger.warn(`No se encontró padre con parentId: ${parentId}`);
        return { isAdmin: false };
      }

      const isAdmin = result.rows[0].isadmin === true;

      logger.info(
        `Resultado admin para parentId ${parentId}: ${isAdmin ? 'TRUE' : 'FALSE'}`,
      );

      return { isAdmin };
    } catch (error) {
      logger.error(
        `Error verificando isadmin para parentId ${parentId}`,
        error,
      );
      throw error;
    } finally {
      client.release();
    }
  }

  /**
   * Elimina de forma transaccional e íntegra la cuenta adulta (`padres`),
   * el perfil infantil asociado (`ninos`) y todos los registros dependientes
   * (dispositivos FCM, tareas, actividades/detalles, libros bloqueados y mapas).
   */
  async deleteAccount(parentId: number): Promise<{ deleted: boolean }> {
    const client = await pool.connect();

    try {
      logger.info(`Iniciando eliminación completa de cuenta parentId=${parentId}`);
      await client.query('BEGIN');

      const parentCheck = await client.query(
        'SELECT parent_id FROM padres WHERE parent_id = $1 FOR UPDATE',
        [parentId],
      );

      if (parentCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        logger.warn(`No se encontró cuenta padre para eliminar parentId=${parentId}`);
        return { deleted: false };
      }

      const kidsResult = await client.query(
        'SELECT children_id FROM ninos WHERE parent_id = $1 FOR UPDATE',
        [parentId],
      );
      const childIds = kidsResult.rows.map((row) => Number(row.children_id));

      if (childIds.length > 0) {
        await client.query(
          `DELETE FROM dispositivos_fcm
           WHERE parent_id = $1 OR children_id = ANY($2::int[])`,
          [parentId, childIds],
        );
        await client.query(
          'DELETE FROM libros_bloqueados WHERE children_id = ANY($1::int[])',
          [childIds],
        );
        await client.query(
          'DELETE FROM tareas WHERE child_id = ANY($1::int[])',
          [childIds],
        );
      } else {
        await client.query(
          'DELETE FROM dispositivos_fcm WHERE parent_id = $1',
          [parentId],
        );
      }

      const deletedActivities =
        childIds.length > 0
          ? await client.query(
              `DELETE FROM actividades
               WHERE parent_id = $1 OR children_id = ANY($2::int[])
               RETURNING activity_detail_id`,
              [parentId, childIds],
            )
          : await client.query(
              `DELETE FROM actividades
               WHERE parent_id = $1
               RETURNING activity_detail_id`,
              [parentId],
            );

      const activityDetailIds = Array.from(
        new Set(
          deletedActivities.rows
            .map((row) => Number(row.activity_detail_id))
            .filter((id) => Number.isFinite(id)),
        ),
      );

      if (activityDetailIds.length > 0) {
        await client.query(
          `DELETE FROM detalles_actividades
           WHERE activity_detail_id = ANY($1::int[])`,
          [activityDetailIds],
        );
      }

      await client.query('DELETE FROM parent_locations WHERE parent_id = $1', [
        parentId,
      ]);
      await client.query('DELETE FROM ninos WHERE parent_id = $1', [parentId]);

      const deletedParent = await client.query(
        'DELETE FROM padres WHERE parent_id = $1 RETURNING parent_id',
        [parentId],
      );

      await client.query('COMMIT');
      const deleted = (deletedParent.rowCount ?? 0) > 0;
      logger.info(
        `Cuenta eliminada exitosamente parentId=${parentId} (ninos=${childIds.length}, actividades=${deletedActivities.rowCount ?? 0})`,
      );
      return { deleted };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error(`Error eliminando cuenta parentId=${parentId}:`, error);
      throw error;
    } finally {
      client.release();
    }
  }
}
