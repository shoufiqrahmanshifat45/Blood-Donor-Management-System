import { Request, Response, NextFunction } from 'express';
import { notificationsService } from '../services/notifications.service.js';

export class NotificationsController {
  async getNotifications(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.getNotifications(req.user!, {
        scope:
          req.query.scope === 'admin' || req.query.scope === 'member'
            ? req.query.scope
            : undefined,
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        status:
          req.query.status === 'unread' || req.query.status === 'read' || req.query.status === 'all'
            ? req.query.status
            : undefined,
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

  async getMemberNotifications(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.getMemberNotifications(req.user!, {
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        status:
          req.query.status === 'unread' || req.query.status === 'read' || req.query.status === 'all'
            ? req.query.status
            : undefined,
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

  async getAdminNotifications(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.getAdminNotifications(req.user!, {
        category: typeof req.query.category === 'string' ? req.query.category : undefined,
        status:
          req.query.status === 'unread' || req.query.status === 'read' || req.query.status === 'all'
            ? req.query.status
            : undefined,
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

  async getMessageHistory(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.getMessageHistory(req.user!, {
        donorId: typeof req.query.donorId === 'string' ? req.query.donorId : undefined,
        bloodRequestId: typeof req.query.bloodRequestId === 'string' ? req.query.bloodRequestId : undefined,
        userId: typeof req.query.userId === 'string' ? req.query.userId : undefined,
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

  async getUnreadCounts(req: Request, res: Response, next: NextFunction) {
    try {
      const counts = await notificationsService.getUnreadCounts(req.user!);
      res.status(200).json({
        success: true,
        data: counts,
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
      const scope =
        req.query.scope === 'admin' || req.query.scope === 'member'
          ? req.query.scope
          : req.body?.scope === 'admin' || req.body?.scope === 'member'
          ? req.body.scope
          : undefined;
      const result = await notificationsService.markAllAsRead(req.user!, scope);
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

  async sendMemberOrAnnouncement(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await notificationsService.sendMemberOrAnnouncement(req.body, req.user!);
      res.status(201).json({
        success: true,
        data: result.notifications,
        meta: { count: result.count },
        message: result.deliveryNote,
      });
    } catch (error) {
      next(error);
    }
  }
}
