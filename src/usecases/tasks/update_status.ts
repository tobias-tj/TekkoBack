import {
  ManageTaskRepo,
  TaskCompletionResult,
} from '../../domain/interfaces/repositories/ManageTaskRepo';

export class UpdateStatus {
  constructor(private manageTask: ManageTaskRepo) {}

  async execute(
    taskId: number,
    childAnswer: number,
    childrenId: number,
  ): Promise<TaskCompletionResult> {
    return await this.manageTask.updateStatusTask(
      taskId,
      childAnswer,
      childrenId,
    );
  }
}
