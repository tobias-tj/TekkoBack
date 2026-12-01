import { CreateActivityDetailsDto } from '../../../domain/interfaces/dto/activity/CreateActivityDetailsDto';
import { CreateActivityDto } from '../../../domain/interfaces/dto/activity/CreateActivityDto';
import { GetActivityDto } from '../../../domain/interfaces/dto/activity/GetActivityDto';
import { GetActivityKidDto } from '../../../domain/interfaces/dto/activity/GetActivityKidDto';
import { ExperienceDto } from '../../../domain/interfaces/dto/kids/ExperienceDto';
import {
  ActivityCompletionResult,
  ManageActivityRepo,
} from '../../../domain/interfaces/repositories/ManageActivityRepo';
import { pool } from '../../database/dbConnection';
import { logger } from '../../logger';

export class ManageActivityRepository implements ManageActivityRepo {
  async createActivityDetails(
    activityDetails: CreateActivityDetailsDto,
  ): Promise<{ activityDetailId: number | null; error?: string }> {
    const client = await pool.connect();

    try {
      await client.query('BEGIN');

      const detailQuery = `
            INSERT INTO detalles_actividades (
              start_activity_time, 
              expiration_activity_time, 
              title_activity, 
              description_activity, 
              experience_activity
            ) VALUES ($1, $2, $3, $4, $5)
            RETURNING activity_detail_id
          `;

      const detailValues = [
        activityDetails.start_activity_time,
        activityDetails.expiration_activity_time,
        activityDetails.title_activity,
        activityDetails.description_activity,
        activityDetails.experience_activity,
      ];

      const result = await client.query(detailQuery, detailValues);
      const activityDetailId = result.rows[0]?.activity_detail_id;

      if (!activityDetailId) {
        throw new Error('No se pudo obtener el ID de la actividad');
      }

      await client.query('COMMIT');
      return { activityDetailId };
    } catch (error: any) {
      await client.query('ROLLBACK');
      logger.error('Error in createActivityDetails:', {
        error: error.message,
        stack: error.stack,
        details: activityDetails,
      });
      return { activityDetailId: null, error: error.message };
    } finally {
      client.release();
    }
  }

  async createActivity(
    activity: CreateActivityDto,
  ): Promise<{ activityId: number | null }> {
    try {
      const activityQuery = `
        INSERT INTO Actividades (
          activity_detail_id, 
          children_id, 
          parent_id, 
          status, 
          status_ref
        ) VALUES ($1, $2, $3, 'PENDING', $4)
        RETURNING activity_id
      `;

      const values = [
        activity.activity_detail_id,
        activity.children_id,
        activity.parent_id,
        activity.status_ref || null,
      ];

      const result = await pool.query(activityQuery, values);

      if (result.rows.length === 0) {
        throw new Error('No se pudo insertar la actividad');
      }

      return { activityId: result.rows[0].activity_id };
    } catch (error) {
      logger.error('Error en ActivityRepository.createActivity:', error);
      throw error;
    }
  }

  async getActivity(
    dateFilter: string,
    parentId: number,
    statusFilter: string | null,
  ): Promise<GetActivityDto[]> {
    try {
      // Base de la consulta SQL
      let queryGetActivity = `
            SELECT 
                da.activity_detail_id,
                da.start_activity_time,
                da.expiration_activity_time,
                da.title_activity,
                da.description_activity,
                da.experience_activity,
                a.activity_id,
                a.status
            FROM 
                detalles_actividades da
            JOIN 
                actividades a ON da.activity_detail_id = a.activity_detail_id
            WHERE 
                $1::date BETWEEN da.start_activity_time::date AND da.expiration_activity_time::date
                AND a.parent_id = $2
        `;

      // Si hay un filtro de estado, lo agregamos a la consulta
      if (statusFilter) {
        queryGetActivity += ` AND a.status = $3`;
      }

      // Creamos el arreglo de valores para la consulta
      const values: (string | number)[] = [dateFilter, parentId];

      // Si hay un filtro de estado, lo agregamos al arreglo de valores
      if (statusFilter) {
        values.push(statusFilter);
      }

      const result = await pool.query(queryGetActivity, values);

      logger.info(
        `Actividades encontradas para ${dateFilter}: ${result.rowCount}`,
      );

      return result.rows.map((row) => ({
        ...row,
        start_activity_time: new Date(row.start_activity_time).toLocaleString(
          'es-PY',
          {
            timeZone: 'America/Asuncion',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          },
        ),
        expiration_activity_time: new Date(
          row.expiration_activity_time,
        ).toLocaleString('es-PY', {
          timeZone: 'America/Asuncion',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      }));
    } catch (error) {
      logger.error('Error en ActivityRepository.createActivity:', error);
      throw error;
    }
  }

  async getActivityKids(
    dateFilter: string,
    kidId: number,
  ): Promise<GetActivityKidDto[]> {
    try {
      let queryGetActivityKid = `
      SELECT 
        da.activity_detail_id,
        da.start_activity_time,
        da.expiration_activity_time,
        da.title_activity,
        da.description_activity,
        da.experience_activity,
        a.activity_id,
        a.status
      FROM 
          detalles_actividades da
      JOIN 
          actividades a ON da.activity_detail_id = a.activity_detail_id
      WHERE 
          $1::date BETWEEN da.start_activity_time::date AND da.expiration_activity_time::date
          AND a.children_id =$2`;

      const values = [dateFilter, kidId];

      const result = await pool.query(queryGetActivityKid, values);

      logger.info(
        `Actividades encontradas para ${dateFilter}: ${result.rowCount}`,
      );

      return result.rows.map((row) => ({
        ...row,
        start_activity_time: new Date(row.start_activity_time).toLocaleString(
          'es-PY',
          {
            timeZone: 'America/Asuncion',
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          },
        ),
        expiration_activity_time: new Date(
          row.expiration_activity_time,
        ).toLocaleString('es-PY', {
          timeZone: 'America/Asuncion',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }),
      }));
    } catch (error) {
      logger.error('Error en ActivityRepository.getActivityKids:', error);
      throw error;
    }
  }

  /**
   * Marca una actividad como completada de forma transaccional e idempotente.
   *
   * Flujo dentro de la transacción:
   * 1. Verifica que la actividad exista y pertenezca al niño (`children_id`).
   * 2. Si ya estaba `COMPLETED`, no suma XP ni vuelve a notificar (`updated: false`).
   * 3. Si estaba `PENDING`, pasa a `COMPLETED`, suma `experience_activity` en
   *    `ninos.exp` y devuelve el snapshot actualizado usando `obtener_nivel_info`.
   */
  async updateActivityStatus(
    activityId: number,
    childrenId: number,
  ): Promise<ActivityCompletionResult> {
    const client = await pool.connect();

    try {
      logger.info(
        `Inicia transacción idempotente para completar actividad ID: ${activityId}`,
      );
      await client.query('BEGIN');

      const activityCheck = await client.query(
        `
        SELECT a.status, da.experience_activity
        FROM actividades a
        JOIN detalles_actividades da
          ON da.activity_detail_id = a.activity_detail_id
        WHERE a.activity_id = $1
          AND a.children_id = $2
        FOR UPDATE OF a
        `,
        [activityId, childrenId],
      );

      if (activityCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        logger.warn(
          `No se encontró actividad ID=${activityId} para childrenId=${childrenId}`,
        );
        return {
          found: false,
          updated: false,
          alreadyCompleted: false,
          earnedExp: 0,
        };
      }

      const activityRow = activityCheck.rows[0];

      const currentExpRes = await client.query(
        `
        SELECT
          full_name,
          exp,
          (obtener_nivel_info(exp)).nivel_actual AS level,
          (obtener_nivel_info(exp)).exp_faltante AS exp_next_level,
          (obtener_nivel_info(exp)).siguiente_nivel AS next_level
        FROM ninos
        WHERE children_id = $1
        FOR UPDATE
        `,
        [childrenId],
      );

      const currentRow = currentExpRes.rows[0];
      const previousLevel = currentRow ? Number(currentRow.level) : 1;

      if (activityRow.status !== 'PENDING') {
        await client.query('COMMIT');
        const snapshot = currentRow
          ? new ExperienceDto(
              currentRow.full_name,
              Number(currentRow.exp),
              Number(currentRow.level),
              Number(currentRow.exp_next_level),
              Number(currentRow.next_level),
            )
          : undefined;

        return {
          found: true,
          updated: false,
          alreadyCompleted: true,
          earnedExp: 0,
          previousLevel,
          experience: snapshot,
        };
      }

      await client.query(
        `
        UPDATE actividades
        SET status = 'COMPLETED'
        WHERE activity_id = $1
          AND children_id = $2
          AND status = 'PENDING'
        `,
        [activityId, childrenId],
      );

      const earnedExp = Math.max(
        0,
        Number(activityRow.experience_activity) || 0,
      );

      const updatedExpRes = await client.query(
        `
        UPDATE ninos
        SET exp = exp + $1
        WHERE children_id = $2
        RETURNING
          full_name,
          exp,
          (obtener_nivel_info(exp)).nivel_actual AS level,
          (obtener_nivel_info(exp)).exp_faltante AS exp_next_level,
          (obtener_nivel_info(exp)).siguiente_nivel AS next_level
        `,
        [earnedExp, childrenId],
      );

      await client.query('COMMIT');

      const updatedRow = updatedExpRes.rows[0];
      const experience = updatedRow
        ? new ExperienceDto(
            updatedRow.full_name,
            Number(updatedRow.exp),
            Number(updatedRow.level),
            Number(updatedRow.exp_next_level),
            Number(updatedRow.next_level),
          )
        : undefined;

      logger.info(
        `Actividad ID=${activityId} completada (+${earnedExp} XP). Nivel ${previousLevel} -> ${experience?.level ?? previousLevel}`,
      );

      return {
        found: true,
        updated: true,
        alreadyCompleted: false,
        earnedExp,
        previousLevel,
        experience,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error actualizando la actividad en transacción', { error });
      throw new Error('Error actualizando la actividad en la base de datos');
    } finally {
      client.release();
    }
  }
}
