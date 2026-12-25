import { CreateParentDto } from '../../domain/interfaces/dto/parent/CreateParentDto';
import { ManageParentRepo } from '../../domain/interfaces/repositories/ManageParentRepo';

export class RegisterParent {
  constructor(private manageParent: ManageParentRepo) {}

  async execute(createParentDto: CreateParentDto) {
    return await this.manageParent.register(createParentDto);
  }

  async executeRegisterGoogle(
    createParentDto: CreateParentDto,
    nameKid: string,
    ageKid: number,
  ) {
    return await this.manageParent.registerGoogle(createParentDto, nameKid, ageKid);
  }

  async executeRegisterApple(
    createParentDto: CreateParentDto,
    nameKid: string,
    ageKid: number,
  ) {
    return await this.manageParent.registerApple(createParentDto, nameKid, ageKid);
  }
}
