import { ManageDeviceRepo } from '../../domain/interfaces/repositories/ManageDeviceRepo';

/**
 * Caso de uso: desactivar un dispositivo al cerrar sesión para dejar de enviar
 * notificaciones push a ese teléfono/tablet sin tocar otros dispositivos activos.
 */
export class DeactivateDevice {
  constructor(private readonly manageDeviceRepo: ManageDeviceRepo) {}

  async execute(parentId: number, installationId: string): Promise<boolean> {
    return await this.manageDeviceRepo.deactivateDevice(
      parentId,
      installationId,
    );
  }
}
