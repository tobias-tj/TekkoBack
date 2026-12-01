import { CreateTaskDto } from '../dto/tasks/CreateTaskDto';
import { ExperienceDto } from '../dto/kids/ExperienceDto';
import { GetTasksKidDto } from '../dto/tasks/GetTasksKidDto';

/**
 * Resultado idempotente al resolver una tarea matemática en el backend:
 * evita otorgar XP doble o enviar notificaciones repetidas en reintentos.
 */
export interface TaskCompletionResult {
  found: boolean;
  updated: boolean;
  alreadyCompleted: boolean;
  isCorrect: boolean;
  correctAnswer?: number;
  earnedExp: number;
  previousLevel?: number;
  experience?: ExperienceDto;
}

export interface ManageTaskRepo {
  createTask(task: CreateTaskDto): Promise<{ taskId: number | null }>;
  updateStatusTask(
    taskId: number,
    childAnswer: number,
    childrenId: number,
  ): Promise<TaskCompletionResult>;
  getTasksByKid(
    childId: number,
  ): Promise<{ pendingTasks: number; tasks: GetTasksKidDto[] }>;
  deleteTasksByKid(childId: number): Promise<boolean>;
}
