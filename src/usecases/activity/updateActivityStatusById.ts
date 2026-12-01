import {
  ActivityCompletionResult,
  ManageActivityRepo,
} from '../../domain/interfaces/repositories/ManageActivityRepo';

export class UpdateActivityStatusById {
  constructor(private manageActivity: ManageActivityRepo) {}

  async execute(
    activityId: number,
    childrenId: number,
  ): Promise<ActivityCompletionResult> {
    return await this.manageActivity.updateActivityStatus(
      activityId,
      childrenId,
    );
  }
}
