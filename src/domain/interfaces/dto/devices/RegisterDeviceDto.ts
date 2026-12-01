import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';

/**
 * Roles permitidos por el CHECK de PostgreSQL en `dispositivos_fcm.device_role`:
 * - PARENT: teléfono de mamá, papá o tutor.
 * - CHILD: teléfono o tablet del niño/niña.
 * - SHARED: teléfono compartido por toda la familia.
 */
export const DEVICE_ROLES = ['PARENT', 'CHILD', 'SHARED'] as const;
export type DeviceRole = (typeof DEVICE_ROLES)[number];

/**
 * Plataformas permitidas por el CHECK de PostgreSQL en `dispositivos_fcm.platform`.
 */
export const DEVICE_PLATFORMS = ['android', 'ios'] as const;
export type DevicePlatform = (typeof DEVICE_PLATFORMS)[number];

/**
 * DTO validado con `class-validator` para registrar o refrescar el token FCM
 * de un dispositivo en la tabla `dispositivos_fcm`.
 *
 * Los campos `parentId` y `childrenId` son `INTEGER` en PostgreSQL y se obtienen
 * desde el JWT autenticado (no confiando en IDs enviados libremente en el body).
 */
export class RegisterDeviceDTO {
  /** ID numérico de la cuenta adulta (`padres.parent_id`, INTEGER en BD). */
  @IsInt({ message: 'parentId debe ser un entero válido.' })
  @Min(1, { message: 'parentId debe ser mayor a 0.' })
  parentId: number;

  /** ID numérico del perfil infantil (`ninos.children_id`, INTEGER en BD). */
  @IsInt({ message: 'childrenId debe ser un entero válido.' })
  @Min(1, { message: 'childrenId debe ser mayor a 0.' })
  childrenId: number;

  /** UUID único de instalación generado en la app (`VARCHAR(100)` en BD). */
  @IsString({ message: 'installationId debe ser texto.' })
  @IsNotEmpty({ message: 'installationId es obligatorio.' })
  @MaxLength(100, {
    message: 'installationId no puede superar 100 caracteres.',
  })
  installationId: string;

  /** Token FCM actual asignado por Firebase al dispositivo (`TEXT` en BD). */
  @IsString({ message: 'fcmToken debe ser texto.' })
  @IsNotEmpty({ message: 'fcmToken es obligatorio.' })
  fcmToken: string;

  /** Rol asignado al dispositivo (`VARCHAR(10)` en BD). */
  @IsIn(DEVICE_ROLES, {
    message: 'deviceRole debe ser PARENT, CHILD o SHARED.',
  })
  deviceRole: DeviceRole;

  /** Sistema operativo del dispositivo (`VARCHAR(15)` en BD). */
  @IsIn(DEVICE_PLATFORMS, {
    message: 'platform debe ser android o ios.',
  })
  platform: DevicePlatform;

  /** Etiqueta amigable opcional, ej. "Tablet de Lucas" (`VARCHAR(80)` en BD). */
  @IsOptional()
  @IsString({ message: 'deviceLabel debe ser texto.' })
  @MaxLength(80, {
    message: 'deviceLabel no puede superar 80 caracteres.',
  })
  deviceLabel?: string;

  constructor(data: {
    parentId: number;
    childrenId: number;
    installationId: string;
    fcmToken: string;
    deviceRole: DeviceRole;
    platform: DevicePlatform;
    deviceLabel?: string;
  }) {
    this.parentId = data.parentId;
    this.childrenId = data.childrenId;
    this.installationId = data.installationId.trim();
    this.fcmToken = data.fcmToken.trim();
    this.deviceRole = data.deviceRole;
    this.platform = data.platform;
    this.deviceLabel = data.deviceLabel?.trim() || undefined;
  }
}
