import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AccountantParamGuard } from '../../auth/guards/accountant-param.guard.js';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { NOTIFICATION_THROTTLE } from '../../common/constants.js';
import { ParseIdPipe } from '../../common/parse-id.pipe.js';
import { UpdateNotificationSettingsDto } from '../dto/fiscal-calendar.dto.js';
import { NotificationSettingsService } from '../services/notification-settings.service.js';

@Controller('accountants/:accountantId/notification-settings')
@UseGuards(JwtAuthGuard, AccountantParamGuard)
export class NotificationSettingsController {
  constructor(
    private readonly notificationSettingsService: NotificationSettingsService,
  ) {}

  @Get()
  get(@Param('accountantId', ParseIdPipe) accountantId: number) {
    return this.notificationSettingsService.get(accountantId);
  }

  @Patch()
  @Throttle(NOTIFICATION_THROTTLE)
  update(
    @Param('accountantId', ParseIdPipe) accountantId: number,
    @Body() body: UpdateNotificationSettingsDto,
  ) {
    return this.notificationSettingsService.update(accountantId, body);
  }

  @Post('resend-confirmation')
  @HttpCode(HttpStatus.OK)
  @Throttle(NOTIFICATION_THROTTLE)
  resendConfirmation(
    @Param('accountantId', ParseIdPipe) accountantId: number,
  ) {
    return this.notificationSettingsService.resendConfirmation(accountantId);
  }

  @Post('test')
  @HttpCode(HttpStatus.OK)
  @Throttle(NOTIFICATION_THROTTLE)
  sendTest(@Param('accountantId', ParseIdPipe) accountantId: number) {
    return this.notificationSettingsService.sendTestNotification(accountantId);
  }
}
