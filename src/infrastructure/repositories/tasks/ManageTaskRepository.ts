import { CreateTaskDto } from '../../../domain/interfaces/dto/tasks/CreateTaskDto';
import { ExperienceDto } from '../../../domain/interfaces/dto/kids/ExperienceDto';
import { GetTasksKidDto } from '../../../domain/interfaces/dto/tasks/GetTasksKidDto';
import {
  ManageTaskRepo,
  TaskCompletionResult,
} from '../../../domain/interfaces/repositories/ManageTaskRepo';
import { pool } from '../../database/dbConnection';
import { logger } from '../../logger';

export class ManageTaskRepository implements ManageTaskRepo {
  async createTask(task: CreateTaskDto): Promise<{ taskId: number | null }> {
    try {
      const taskQuery = `
                INSERT INTO tareas (
                    parent_id,
                    child_id,
                    number1,
                    number2,
                    operation,
                    correct_answer
                ) VALUES($1, $2, $3, $4, $5, $6)
                 RETURNING task_id
            `;

      const values = [
        task.parentId,
        task.childrenId,
        task.number1,
        task.number2,
        task.operation,
        task.correctAnswer,
      ];

      const result = await pool.query(taskQuery, values);

      if (result.rows.length === 0) {
        throw new Error('No se pudo insertar la tarea');
      }

      return { taskId: result.rows[0].task_id };
    } catch (error) {
      logger.error('Error en TaskRepository.createTask: ', error);
      throw error;
    }
  }

  /**
   * Marca una tarea matemática como resuelta de forma transaccional e idempotente.
   *
   * Regla de experiencia:
   * - Respuesta correcta: +5 XP
   * - Respuesta incorrecta (participación): +2 XP
   * Si la tarea ya estaba `is_completed = TRUE`, devuelve `alreadyCompleted: true`
   * sin sumar XP adicional ni disparar una segunda notificación push.
   */
  async updateStatusTask(
    taskId: number,
    childAnswer: number,
    childrenId: number,
  ): Promise<TaskCompletionResult> {
    const client = await pool.connect();

    try {
      logger.info(
        `Inicia transacción idempotente para tarea ID: ${taskId}`,
      );
      await client.query('BEGIN');

      const taskCheck = await client.query(
        `
        SELECT is_completed, correct_answer, child_answer
        FROM tareas
        WHERE task_id = $1
          AND child_id = $2
        FOR UPDATE
        `,
        [taskId, childrenId],
      );

      if (taskCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        logger.warn(
          `No se encontró tarea ID=${taskId} para childrenId=${childrenId}`,
        );
        return {
          found: false,
          updated: false,
          alreadyCompleted: false,
          isCorrect: false,
          earnedExp: 0,
        };
      }

      const taskRow = taskCheck.rows[0];
      const correctAnswer = Number(taskRow.correct_answer);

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

      if (taskRow.is_completed === true) {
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
          isCorrect: Number(taskRow.child_answer) === correctAnswer,
          correctAnswer,
          earnedExp: 0,
          previousLevel,
          experience: snapshot,
        };
      }

      await client.query(
        `
        UPDATE tareas
        SET
          is_completed = TRUE,
          child_answer = $1
        WHERE task_id = $2
          AND child_id = $3
          AND is_completed = FALSE
        `,
        [childAnswer, taskId, childrenId],
      );

      const isCorrect = Number(childAnswer) === correctAnswer;
      const earnedExp = isCorrect ? 5 : 2;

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
        `Tarea ID=${taskId} completada (correcta=${isCorrect}, +${earnedExp} XP). Nivel ${previousLevel} -> ${experience?.level ?? previousLevel}`,
      );

      return {
        found: true,
        updated: true,
        alreadyCompleted: false,
        isCorrect,
        correctAnswer,
        earnedExp,
        previousLevel,
        experience,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      logger.error('Error en TaskRepository.updateStatusTask:', { error });
      throw new Error('Error actualizando la tarea en la base de datos');
    } finally {
      client.release();
    }
  }

  async getTasksByKid(
    childId: number,
  ): Promise<{ pendingTasks: number; tasks: GetTasksKidDto[] }> {
    try {
      logger.info(
        `Inicia proceso para obtener las tareas por ID Kid: ${childId}`,
      );

      // Consulta para obtener las tareas
      const queryGetTasks = `
          SELECT 
            task_id AS taskId,
            number1,
            number2,
            operation,
            correct_answer AS correctAnswer,
            is_completed AS isCompleted,
            child_answer AS childAnswer
          FROM tareas
          WHERE child_id = $1
          ORDER BY created_at DESC;
        `;

      const tasksResult = await pool.query(queryGetTasks, [childId]);

      // Consulta para obtener el conteo de tareas pendientes
      const queryPending = `
          SELECT COUNT(*) AS pendingTasks
          FROM tareas
          WHERE child_id = $1 AND is_completed = false;
        `;

      const pendingResult = await pool.query(queryPending, [childId]);
      const pendingTasks = parseInt(pendingResult.rows[0].pendingtasks, 10);

      return {
        pendingTasks,
        tasks: tasksResult.rows,
      };
    } catch (error) {
      logger.error('Error en TaskRepository.getTasksByKid:', error);
      throw error;
    }
  }

  async deleteTasksByKid(childId: number): Promise<boolean> {
    try {
      logger.info(`Inicia proceso para eliminar tareas por ID Kid: ${childId}`);

      const query = `DELETE FROM tareas WHERE child_id = $1`;
      const result = await pool.query(query, [childId]);

      if (result.rowCount === 0) {
        logger.warn(
          `No se encontraron tareas para eliminar con ID Kid: ${childId}`,
        );
        return false;
      }

      logger.info(`Tareas eliminadas para el alumno con ID Kid: ${childId}`);
      return true;
    } catch (error) {
      logger.error('Error en TaskRepository.deleteTasksByKid:', error);
      throw new Error('Error eliminando las tareas en la base de datos');
    }
  }
}
