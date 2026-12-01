import {
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { DEVICE_ROLES, DeviceRole } from './RegisterDeviceDto';

/**
 * DTO validado con `class-validator` para actualizar el rol o las preferencias
 * de notificación de un dispositivo existente en `dispositivos_fcm`.
 *
 * IMPORTANTE: En PostgreSQL `notify_tasks`, `notify_activities` y
 * `notify_completions` son `BOOLEAN`, por lo que aquí son `boolean` (no string).
 */
export class UpdateDevicePreferencesDTO {
  /** ID numérico de la cuenta adulta (`padres.parent_id`, INTEGER en BD). */
  @IsInt({ message: 'parentId debe ser un entero válido.' })
  @Min(1, { message: 'parentId debe ser mayor a 0.' })
  parentId: number;

  /** UUID único de instalación del teléfono/tablet (`VARCHAR(100)` en BD). */
  @IsString({ message: 'installationId debe ser texto.' })
  @IsNotEmpty({ message: 'installationId es obligatorio.' })
  @MaxLength(100, {
    message: 'installationId no puede superar 100 caracteres.',
  })
  installationId: string;

  /** Nuevo rol opcional del dispositivo (`PARENT`, `CHILD` o `SHARED`). */
  @IsOptional()
  @IsIn(DEVICE_ROLES, {
    message: 'deviceRole debe ser PARENT, CHILD o SHARED.',
  })
  deviceRole?: DeviceRole;

  /** Si el dispositivo quiere recibir avisos de nuevas tareas matemáticas (`BOOLEAN`). */
  @IsOptional()
  @IsBoolean({ message: 'notifyTasks debe ser booleano (true/false).' })
  notifyTasks?: boolean;

  /** Si el dispositivo quiere recibir avisos de nuevas actividades (`BOOLEAN`). */
  @IsOptional()
  @IsBoolean({ message: 'notifyActivities debe ser booleano (true/false).' })
  notifyActivities?: boolean;

  /** Si el dispositivo adulto quiere recibir avisos al completarse algo (`BOOLEAN`). */
  @IsOptional()
  @IsBoolean({ message: 'notifyCompletions debe ser booleano (true/false).' })
  notifyCompletions?: boolean;

  constructor(data: {
    parentId: number;
    installationId: string;
    deviceRole?: DeviceRole;
    notifyTasks?: boolean;
    notifyActivities?: boolean;
    notifyCompletions?: boolean;
  }) {
    this.parentId = data.parentId;
    this.installationId = data.installationId.trim();
    this.deviceRole = data.deviceRole;
    this.notifyTasks = data.notifyTasks;
    this.notifyActivities = data.notifyActivities;
    this.notifyCompletions = data.notifyCompletions;
  }
}
