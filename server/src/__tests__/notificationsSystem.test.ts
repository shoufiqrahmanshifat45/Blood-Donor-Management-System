import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { NotificationCategory, NotificationType, Role } from '@prisma/client';
import { app } from '../app.js';
import { prisma } from '../db/prisma.js';
import { env } from '../config/env.js';
import { notificationsService } from '../services/notifications.service.js';

function signTestToken(user: { id: string; email: string; role: Role }) {
  return jwt.sign(
    { userId: user.id, email: user.email, role: user.role },
    env.JWT_SECRET,
    { expiresIn: '2h' }
  );
}

describe('Separated Role-Aware Notification System (Admin vs Member E2E)', () => {
  test('Full workflow across SUPER_ADMIN, ADMIN, Eligible Donor, Irrelevant Donor, Requester, and Non-Donor', async () => {
    const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
    const hash = await bcrypt.hash('TestPass123!', 10);

    // 1. Provision isolated test users across all required personas
    const [superAdmin, admin, donorEligibleUser, donorIrrelevantUser, requesterUser, plainMemberUser] =
      await Promise.all([
        prisma.user.create({
          data: {
            name: 'Super Admin Notif Tester',
            email: `sa_notif_${suffix}@example.com`,
            password: hash,
            role: Role.SUPER_ADMIN,
            isActive: true,
          },
        }),
        prisma.user.create({
          data: {
            name: 'Admin Notif Tester',
            email: `admin_notif_${suffix}@example.com`,
            password: hash,
            role: Role.ADMIN,
            isActive: true,
          },
        }),
        prisma.user.create({
          data: {
            name: 'Eligible O- Donor',
            email: `donor_elig_${suffix}@example.com`,
            password: hash,
            role: Role.DONOR,
            phone: `+8801710${Math.floor(100000 + Math.random() * 899999)}`,
            isActive: true,
          },
        }),
        prisma.user.create({
          data: {
            name: 'Irrelevant AB+ Donor',
            email: `donor_irrel_${suffix}@example.com`,
            password: hash,
            role: Role.DONOR,
            phone: `+8801810${Math.floor(100000 + Math.random() * 899999)}`,
            isActive: true,
          },
        }),
        prisma.user.create({
          data: {
            name: 'Blood Requester Member',
            email: `req_member_${suffix}@example.com`,
            password: hash,
            role: Role.DONOR,
            phone: `+8801910${Math.floor(100000 + Math.random() * 899999)}`,
            isActive: true,
          },
        }),
        prisma.user.create({
          data: {
            name: 'Non-Donor Plain Member',
            email: `plain_member_${suffix}@example.com`,
            password: hash,
            role: Role.DONOR,
            isActive: true,
          },
        }),
      ]);

    const saToken = signTestToken(superAdmin);
    const adminToken = signTestToken(admin);
    const eligibleDonorToken = signTestToken(donorEligibleUser);
    const irrelevantDonorToken = signTestToken(donorIrrelevantUser);
    const requesterToken = signTestToken(requesterUser);
    const plainMemberToken = signTestToken(plainMemberUser);

    let eligibleDonorId = '';
    let irrelevantDonorId = '';
    let emergencyRequestId = '';
    let appointmentId = '';
    let broadcastId = '';

    try {
      // 2. Register Donors -> triggers Admin DONOR_REGISTRATION & welcome Member alert
      const d1Res = await request(app)
        .post('/api/donors')
        .set('Authorization', `Bearer ${eligibleDonorToken}`)
        .send({
          name: 'Eligible O- Donor',
          bloodGroup: 'O-',
          gender: 'Male',
          age: 26,
          phone: donorEligibleUser.phone,
          district: 'Dhaka',
          thana: 'Dhanmondi',
          isAvailable: true,
          readyForEmergency: true,
        });
      assert.equal(d1Res.status, 201);
      eligibleDonorId = d1Res.body.data.id;

      const d2Res = await request(app)
        .post('/api/donors')
        .set('Authorization', `Bearer ${irrelevantDonorToken}`)
        .send({
          name: 'Irrelevant AB+ Donor',
          bloodGroup: 'AB+',
          gender: 'Female',
          age: 25,
          phone: donorIrrelevantUser.phone,
          district: 'Sylhet',
          thana: 'Sylhet Sadar',
          isAvailable: true,
          readyForEmergency: true,
        });
      assert.equal(d2Res.status, 201);
      irrelevantDonorId = d2Res.body.data.id;

      // Verify Admin & Super Admin operational feeds received donor registration
      const adminNotifsAfterDonor = await request(app)
        .get('/api/notifications/admin')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(adminNotifsAfterDonor.status, 200);
      assert.ok(
        adminNotifsAfterDonor.body.data.some(
          (n: any) => n.category === 'DONOR_REGISTRATION' && n.donorId === eligibleDonorId
        )
      );

      // Verify plain Member does NOT get Admin operational notifications (gets 403 on /admin)
      const memberOnAdminEndpoint = await request(app)
        .get('/api/notifications/admin')
        .set('Authorization', `Bearer ${plainMemberToken}`);
      assert.equal(memberOnAdminEndpoint.status, 403);

      // 3. Requester submits Emergency O+ Blood Request in Dhaka
      const reqRes = await request(app)
        .post('/api/blood-requests')
        .set('Authorization', `Bearer ${requesterToken}`)
        .send({
          patientName: 'Emergency Test Patient',
          hospital: 'Dhaka Medical College Hospital, Dhaka',
          bloodGroup: 'O+',
          units: 2,
          urgency: 'Urgent',
          contactPhone: requesterUser.phone,
        });
      assert.equal(reqRes.status, 201);
      emergencyRequestId = reqRes.body.data.id;

      // Verify Super Admin sees EMERGENCY_ALERT in Admin operational feed
      const saAdminFeed = await request(app)
        .get('/api/notifications/admin?category=EMERGENCY_ALERT')
        .set('Authorization', `Bearer ${saToken}`);
      assert.equal(saAdminFeed.status, 200);
      assert.ok(
        saAdminFeed.body.data.some(
          (n: any) => n.bloodRequestId === emergencyRequestId && n.category === 'EMERGENCY_ALERT'
        )
      );

      // Verify Requester receives REQUEST_UPDATE confirmation in Member Notification Center
      const reqMemberFeed = await request(app)
        .get('/api/notifications/member')
        .set('Authorization', `Bearer ${requesterToken}`);
      assert.equal(reqMemberFeed.status, 200);
      assert.ok(
        reqMemberFeed.body.data.some(
          (n: any) => n.bloodRequestId === emergencyRequestId && n.category === 'REQUEST_UPDATE'
        )
      );

      // Verify Eligible compatible Dhaka O- Donor receives targeted EMERGENCY_ALERT
      // AND verify requester's private phone number is NOT leaked in that alert
      const eligibleDonorFeed = await request(app)
        .get('/api/notifications/member')
        .set('Authorization', `Bearer ${eligibleDonorToken}`);
      assert.equal(eligibleDonorFeed.status, 200);
      const targetedAlert = eligibleDonorFeed.body.data.find(
        (n: any) => n.bloodRequestId === emergencyRequestId && n.category === 'EMERGENCY_ALERT'
      );
      assert.ok(targetedAlert);
      assert.equal(targetedAlert.message.includes(requesterUser.phone!), false);

      // Verify Irrelevant AB+ Sylhet Donor & Plain Non-Donor Member did NOT receive the O+ Dhaka alert
      const [irrelFeed, plainFeed] = await Promise.all([
        request(app).get('/api/notifications/member').set('Authorization', `Bearer ${irrelevantDonorToken}`),
        request(app).get('/api/notifications/member').set('Authorization', `Bearer ${plainMemberToken}`),
      ]);
      assert.equal(
        irrelFeed.body.data.some((n: any) => n.bloodRequestId === emergencyRequestId),
        false
      );
      assert.equal(
        plainFeed.body.data.some((n: any) => n.bloodRequestId === emergencyRequestId),
        false
      );

      // 4. Request Status Update -> notifies Request Owner & Admin
      const statusRes = await request(app)
        .patch(`/api/blood-requests/${emergencyRequestId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'Fulfilled' });
      assert.equal(statusRes.status, 200);

      const reqFeedAfterFulfill = await request(app)
        .get('/api/notifications/member?category=REQUEST_UPDATE')
        .set('Authorization', `Bearer ${requesterToken}`);
      assert.ok(
        reqFeedAfterFulfill.body.data.some(
          (n: any) =>
            n.bloodRequestId === emergencyRequestId && n.title.includes('Fulfilled')
        )
      );

      // 5. Appointment booking + cancellation triggers notifications
      const aptRes = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${eligibleDonorToken}`)
        .send({
          donorId: eligibleDonorId,
          donorName: 'Eligible O- Donor',
          donorPhone: donorEligibleUser.phone,
          bloodGroup: 'O-',
          appointmentDate: '2027-07-10',
          appointmentTime: '10:30 AM',
          location: 'Dhaka Medical College Hospital',
        });
      assert.equal(aptRes.status, 201);
      appointmentId = aptRes.body.data.id;

      const aptMemberFeed = await request(app)
        .get('/api/notifications/member?category=APPOINTMENT_UPDATE')
        .set('Authorization', `Bearer ${eligibleDonorToken}`);
      assert.ok(aptMemberFeed.body.data.some((n: any) => n.appointmentId === appointmentId));

      // 6. Admin sends private Donor Message -> Member sees it, Admin operational feed EXCLUDES it, another member cannot read/mark it!
      const msgRes = await request(app)
        .post('/api/notifications/send-donor')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          donorId: eligibleDonorId,
          title: 'Private Screening Notice',
          message: 'Please bring your donor ID card tomorrow morning.',
          channel: 'IN_APP',
        });
      assert.equal(msgRes.status, 201);
      const privateMsgId = msgRes.body.data.id;

      // Eligible Donor sees private Admin message
      const donorMsgFeed = await request(app)
        .get('/api/notifications/member?category=ADMIN_MESSAGE')
        .set('Authorization', `Bearer ${eligibleDonorToken}`);
      assert.ok(donorMsgFeed.body.data.some((n: any) => n.id === privateMsgId));

      // Admin operational feed MUST NEVER contain ADMIN_MESSAGE
      const adminOpCheck = await request(app)
        .get('/api/notifications/admin')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(
        adminOpCheck.body.data.some((n: any) => n.category === 'ADMIN_MESSAGE' || n.id === privateMsgId),
        false
      );

      // Message history endpoint cleanly shows it separately for Admin
      const histRes = await request(app)
        .get('/api/notifications/messages/history')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(histRes.status, 200);
      assert.ok(histRes.body.data.some((n: any) => n.id === privateMsgId));

      // Plain member attempting to mark Donor's private message as read must get 403 Forbidden
      const crossUserMark = await request(app)
        .patch(`/api/notifications/${privateMsgId}/read`)
        .set('Authorization', `Bearer ${plainMemberToken}`);
      assert.equal(crossUserMark.status, 403);

      // Donor marks own private message read -> updates readAt
      const ownerMark = await request(app)
        .patch(`/api/notifications/${privateMsgId}/read`)
        .set('Authorization', `Bearer ${eligibleDonorToken}`);
      assert.equal(ownerMark.status, 200);
      assert.equal(ownerMark.body.data.isRead, true);
      assert.ok(ownerMark.body.data.readAt);

      // 7. System-wide ALL_MEMBERS announcement: independent per-user read tracking
      const forbiddenBulk = await request(app)
        .post('/api/notifications/send-member')
        .set('Authorization', `Bearer ${plainMemberToken}`)
        .send({
          mode: 'ALL_MEMBERS',
          title: 'Hacked Bulk',
          message: 'Should fail',
        });
      assert.equal(forbiddenBulk.status, 403);

      const annRes = await request(app)
        .post('/api/notifications/send-member')
        .set('Authorization', `Bearer ${saToken}`)
        .send({
          mode: 'ALL_MEMBERS',
          title: 'National Blood Donor Day Schedule',
          message: 'Special awareness drive across all 64 districts this Friday.',
        });
      assert.equal(annRes.status, 201);
      broadcastId = annRes.body.data[0].id;

      // Eligible Donor marks announcement read -> Plain Member still sees it as UNREAD!
      await request(app)
        .patch(`/api/notifications/${broadcastId}/read`)
        .set('Authorization', `Bearer ${eligibleDonorToken}`);

      const plainAfterRead = await request(app)
        .get('/api/notifications/member?category=SYSTEM_ANNOUNCEMENT')
        .set('Authorization', `Bearer ${plainMemberToken}`);
      const plainAnn = plainAfterRead.body.data.find((n: any) => n.id === broadcastId);
      assert.ok(plainAnn);
      assert.equal(plainAnn.isRead, false);

      // 8. Idempotency verification: repeating same eventKey produces 0 duplicate rows
      const idemKey = `idempotency-test-${suffix}`;
      await notificationsService.notifyMemberUser({
        userId: plainMemberUser.id,
        title: 'Idempotent Notice',
        message: 'Should appear only once.',
        category: NotificationCategory.SYSTEM_ANNOUNCEMENT,
        type: NotificationType.INFO,
        eventKey: idemKey,
      });
      await notificationsService.notifyMemberUser({
        userId: plainMemberUser.id,
        title: 'Idempotent Notice',
        message: 'Should appear only once.',
        category: NotificationCategory.SYSTEM_ANNOUNCEMENT,
        type: NotificationType.INFO,
        eventKey: idemKey,
      });
      const dupCheck = await prisma.notification.count({
        where: {
          userId: plainMemberUser.id,
          eventKey: `${idemKey}:member:${plainMemberUser.id}`,
        },
      });
      assert.equal(dupCheck, 1);

      // 9. Mark-all-read respects scope cleanly
      const markAllMemberRes = await request(app)
        .post('/api/notifications/mark-all-read?scope=member')
        .set('Authorization', `Bearer ${plainMemberToken}`);
      assert.equal(markAllMemberRes.status, 200);

      const unreadCheck = await request(app)
        .get('/api/notifications/unread-count')
        .set('Authorization', `Bearer ${plainMemberToken}`);
      assert.equal(unreadCheck.status, 200);
      assert.equal(unreadCheck.body.data.memberUnreadCount, 0);
    } finally {
      // Safe surgical cleanup ONLY of test records created by this test
      if (broadcastId) {
        await prisma.notification.delete({ where: { id: broadcastId } }).catch(() => {});
      }
      if (appointmentId) {
        await prisma.notification.deleteMany({ where: { appointmentId } }).catch(() => {});
        await prisma.appointment.delete({ where: { id: appointmentId } }).catch(() => {});
      }
      if (emergencyRequestId) {
        await prisma.notification.deleteMany({ where: { bloodRequestId: emergencyRequestId } }).catch(() => {});
        await prisma.bloodRequest.delete({ where: { id: emergencyRequestId } }).catch(() => {});
      }
      const createdDonorIds = [eligibleDonorId, irrelevantDonorId].filter(Boolean);
      if (createdDonorIds.length > 0) {
        await prisma.notification.deleteMany({ where: { donorId: { in: createdDonorIds } } }).catch(() => {});
        await prisma.donor.deleteMany({ where: { id: { in: createdDonorIds } } }).catch(() => {});
      }
      const userIds = [
        superAdmin.id,
        admin.id,
        donorEligibleUser.id,
        donorIrrelevantUser.id,
        requesterUser.id,
        plainMemberUser.id,
      ];
      await prisma.notification.deleteMany({ where: { userId: { in: userIds } } }).catch(() => {});
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
  });
});
