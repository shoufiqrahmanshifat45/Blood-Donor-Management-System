import { Request, Response, NextFunction } from 'express';
import { NotificationsService } from '../services/notifications.service.js';

const notificationsService = new NotificationsService();

export class NotificationsController {
  async getNotifications(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.getNotifications(req.user!, {
        donorId: typeof req.query.donorId === 'string' ? req.query.donorId : undefined,
        bloodRequestId: typeof req.query.bloodRequestId === 'string' ? req.query.bloodRequestId : undefined,
      });
      res.status(200).json({
        success: true,
        data: result.notifications,
        meta: {
          unreadCount: result.unreadCount,
        },
      });
    } catch (error) {
      next(error);
    }
  }

  async markAsRead(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.markAsRead(req.params.id, req.user!);
      res.status(200).json({
        success: true,
        data: result,
      });
    } catch (error) {
      next(error);
    }
  }

  async markAllAsRead(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.markAllAsRead(req.user!);
      res.status(200).json({
        success: true,
        message: result.message,
      });
    } catch (error) {
      next(error);
    }
  }

  async sendDonorMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.sendDonorMessage(req.body, req.user!);
      res.status(201).json({
        success: true,
        data: result.notification,
        message: result.deliveryNote,
      });
    } catch (error) {
      next(error);
    }
  }

  async sendRequestMessage(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.sendBloodRequestMessage(req.body, req.user!);
      res.status(201).json({
        success: true,
        data: result.notifications,
        message: result.deliveryNote,
      });
    } catch (error) {
      next(error);
    }
  }
}