import { CreateActivityDetailsDto } from '../dto/activity/CreateActivityDetailsDto';
import { CreateActivityDto } from '../dto/activity/CreateActivityDto';
import { GetActivityDto } from '../dto/activity/GetActivityDto';
import { GetActivityKidDto } from '../dto/activity/GetActivityKidDto';
import { ExperienceDto } from '../dto/kids/ExperienceDto';

/**
 * Resultado idempotente al completar una actividad en el backend:
 * garantiza que los puntos XP y la notificación push se emitan una única vez.
 */
export interface ActivityCompletionResult {
  found: boolean;
  updated: boolean;
  alreadyCompleted: boolean;
  earnedExp: number;
  previousLevel?: number;
  experience?: ExperienceDto;
}

export interface ManageActivityRepo {
  createActivityDetails(
    activityDetails: CreateActivityDetailsDto,
  ): Promise<{ activityDetailId: number | null; error?: string }>;
  createActivity(
    activity: CreateActivityDto,
  ): Promise<{ activityId: number | null }>;
  getActivity(
    dateFilter: string,
    parentId: number,
    statusFilter: string | null,
  ): Promise<GetActivityDto[]>;
  getActivityKids(
    dateFilter: string,
    kidId: number,
  ): Promise<GetActivityKidDto[]>;
  updateActivityStatus(
    activityId: number,
    childrenId: number,
  ): Promise<ActivityCompletionResult>;
}
