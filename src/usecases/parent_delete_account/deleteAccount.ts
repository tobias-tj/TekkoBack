import { ManageParentRepo } from '../../domain/interfaces/repositories/ManageParentRepo';

export class DeleteParentAccount {
  constructor(private manageParent: ManageParentRepo) {}

  async execute(parentId: number): Promise<{ deleted: boolean }> {
    return await this.manageParent.deleteAccount(parentId);
  }
}
