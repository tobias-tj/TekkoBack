import { RegisterDeviceDTO } from '../../domain/interfaces/dto/devices/RegisterDeviceDto';
import { ManageDeviceRepo } from '../../domain/interfaces/repositories/ManageDeviceRepo';

/**
 * Caso de uso: registrar un dispositivo nuevo o actualizar su token FCM y rol.
 * Se ejecuta tras login/registro, al elegir quién usa el dispositivo o cuando
 * Firebase refresca el token (`onTokenRefresh`).
 */
export class RegisterOrRefreshDevice {
  constructor(private readonly manageDeviceRepo: ManageDeviceRepo) {}

  async execute(dto: RegisterDeviceDTO): Promise<void> {
    await this.manageDeviceRepo.registerOrRefreshDevice(dto);
  }
}
