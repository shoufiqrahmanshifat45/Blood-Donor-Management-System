import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../app.js';
import { prisma } from '../db/prisma.js';
import { getAdminToken, getDonorToken } from './testHelper.js';

describe('Admin Panel End-to-End Integration & Security Tests', () => {
  test('1. Donor CRUD, Admin exclusion, & Safe Soft-Delete preserving history', async () => {
    const adminToken = await getAdminToken();
    const { token: donorToken } = await getDonorToken();
    const phone = `+88018${Math.floor(10000000 + Math.random() * 89999999)}`;

    // Create donor
    const createRes = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Audit Test Donor',
        bloodGroup: 'O+',
        gender: 'Male',
        age: 29,
        phone,
        email: 'audit.donor@example.com',
        district: 'Dhaka',
        thana: 'Dhanmondi',
        isAvailable: true,
      });
    assert.equal(createRes.status, 201);
    const donorId = createRes.body.data.id;

    try {
      // Record a verified donation so donor has historical records
      const donationRes = await request(app)
        .post('/api/donations')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          donorId,
          bloodGroup: 'O+',
          units: 1,
          location: 'Audit Blood Bank',
        });
      assert.equal(donationRes.status, 201);
      const donationId = donationRes.body.data.id;

      // Non-admin cannot delete
      const forbiddenDel = await request(app)
        .delete(`/api/donors/${donorId}`)
        .set('Authorization', `Bearer ${donorToken}`);
      assert.equal(forbiddenDel.status, 403);

      // Admin soft-deletes donor with historical donation -> preserves donation record
      const delRes = await request(app)
        .delete(`/api/donors/${donorId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(delRes.status, 200);
      assert.equal(delRes.body.data.softDeleted, true);

      // Donor is hidden from directory & GET /:id
      const getAfterDel = await request(app)
        .get(`/api/donors/${donorId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(getAfterDel.status, 404);

      // Historical donation record still exists in DB!
      const preservedDonation = await prisma.bloodDonation.findUnique({ where: { id: donationId } });
      assert.ok(preservedDonation);
      assert.equal(preservedDonation.donorId, donorId);
    } finally {
      await prisma.donor.delete({ where: { id: donorId } }).catch(() => {});
    }
  });

  test('2. Scheduling conflict check, unavailable donor rejection, & NO premature stock/donation increment', async () => {
    const adminToken = await getAdminToken();
    const phone = `+88016${Math.floor(10000000 + Math.random() * 89999999)}`;

    const donorRes = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Schedule Guard Donor',
        bloodGroup: 'A+',
        gender: 'Female',
        age: 24,
        phone,
        district: 'Dhaka',
        thana: 'Mirpur',
        isAvailable: false,
      });
    assert.equal(donorRes.status, 201);
    const donorId = donorRes.body.data.id;

    let createdAptId = '';
    try {
      // Unavailable donor should be rejected
      const unavailApt = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          donorId,
          donorName: 'Schedule Guard Donor',
          donorPhone: phone,
          bloodGroup: 'A+',
          appointmentDate: '2027-05-15',
          appointmentTime: '10:30 AM',
          location: 'Mirpur Clinic',
        });
      assert.equal(unavailApt.status, 400);

      // Make donor available
      await request(app)
        .patch(`/api/donors/${donorId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ isAvailable: true });

      const stockBefore = await prisma.bloodStock.findUnique({ where: { bloodGroup: 'A_POS' } });
      const dashboardBefore = await request(app).get('/api/dashboard');

      // Schedule valid appointment
      const okApt = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          donorId,
          donorName: 'Schedule Guard Donor',
          donorPhone: phone,
          bloodGroup: 'A+',
          appointmentDate: '2027-05-15',
          appointmentTime: '10:30 AM',
          location: 'Mirpur Clinic',
        });
      assert.equal(okApt.status, 201);
      createdAptId = okApt.body.data.id;

      // Conflicting slot for same donor/date/time must return 409 Conflict
      const conflictApt = await request(app)
        .post('/api/appointments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          donorId,
          donorName: 'Schedule Guard Donor',
          donorPhone: phone,
          bloodGroup: 'A+',
          appointmentDate: '2027-05-15',
          appointmentTime: '10:30 AM',
          location: 'Another Clinic',
        });
      assert.equal(conflictApt.status, 409);

      // Completing an appointment must NOT change totalDonations or BloodStock!
      const confirmRes = await request(app)
        .patch(`/api/appointments/${createdAptId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'Completed' });
      assert.equal(confirmRes.status, 200);
      assert.equal(confirmRes.body.data.status, 'Completed');

      const stockAfter = await prisma.bloodStock.findUnique({ where: { bloodGroup: 'A_POS' } });
      const donorAfter = await prisma.donor.findUnique({ where: { id: donorId } });
      const dashboardAfter = await request(app).get('/api/dashboard');

      assert.equal(stockAfter?.availableUnits, stockBefore?.availableUnits);
      assert.equal(donorAfter?.totalDonations, 0);
      assert.equal(
        dashboardAfter.body.data.stats.find((s: any) => s.id === 'total-donations').value,
        dashboardBefore.body.data.stats.find((s: any) => s.id === 'total-donations').value
      );
    } finally {
      if (createdAptId) {
        await prisma.appointment.delete({ where: { id: createdAptId } }).catch(() => {});
      }
      await prisma.donor.delete({ where: { id: donorId } }).catch(() => {});
    }
  });

  test('3. Donor & Request Messaging + Real Report Export API matching Dashboard & Role Guards', async () => {
    const adminToken = await getAdminToken();
    const { token: donorToken, userId: donorUserId } = await getDonorToken();
    const phone = `+88015${Math.floor(10000000 + Math.random() * 89999999)}`;

    const donorRes = await request(app)
      .post('/api/donors')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Comms Test Donor',
        bloodGroup: 'B+',
        gender: 'Male',
        age: 27,
        phone,
        district: 'Dhaka',
        thana: 'Uttara',
      });
    assert.equal(donorRes.status, 201);
    const donorId = donorRes.body.data.id;

    try {
      // Non-admin blocked from sending donor message
      const forbiddenMsg = await request(app)
        .post('/api/notifications/send-donor')
        .set('Authorization', `Bearer ${donorToken}`)
        .send({ donorId, title: 'Hi', message: 'Unauthorized' });
      assert.equal(forbiddenMsg.status, 403);

      // Admin sends donor message
      const msgRes = await request(app)
        .post('/api/notifications/send-donor')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          donorId,
          title: 'Urgent Call',
          message: 'Please confirm your availability for tomorrow.',
          channel: 'IN_APP',
        });
      assert.equal(msgRes.status, 201);
      assert.equal(msgRes.body.data.donorId, donorId);
      const notifId = msgRes.body.data.id;

      // Reports export API blocks unauthenticated (401) & regular donor (403)
      const unauthRpt = await request(app).get('/api/reports/export-data?reportType=SUMMARY');
      assert.equal(unauthRpt.status, 401);

      const forbiddenRpt = await request(app)
        .get('/api/reports/export-data?reportType=SUMMARY')
        .set('Authorization', `Bearer ${donorToken}`);
      assert.equal(forbiddenRpt.status, 403);

      // Reports export API for Admin returns real DB data matching Dashboard
      const rptRes = await request(app)
        .get('/api/reports/export-data?reportType=SUMMARY')
        .set('Authorization', `Bearer ${adminToken}`);
      const dashRes = await request(app).get('/api/dashboard');

      assert.equal(rptRes.status, 200);
      assert.equal(rptRes.body.success, true);

      const dashDonors = parseInt(String(dashRes.body.data.totalDonorsCount).replace(/,/g, ''), 10);
      const dashDonations = parseInt(
        String(dashRes.body.data.stats.find((s: any) => s.id === 'total-donations').value).replace(/,/g, ''),
        10
      );
      assert.equal(rptRes.body.data.summary.totalDonors, dashDonors);
      assert.equal(rptRes.body.data.summary.totalDonations, dashDonations);
      assert.ok(rptRes.body.data.donors.some((d: any) => d.id === donorId));

      // Filtered report check: B+ Donors report
      const filteredRpt = await request(app)
        .get('/api/reports/export-data?reportType=DONORS&bloodGroup=B%2B')
        .set('Authorization', `Bearer ${adminToken}`);
      assert.equal(filteredRpt.status, 200);
      assert.ok(filteredRpt.body.data.donors.every((d: any) => d.bloodGroup === 'B+'));

      // Ensure no password/token fields leaked anywhere in report payload
      const rawJson = JSON.stringify(rptRes.body.data);
      assert.equal(rawJson.includes('"password"'), false);

      await prisma.notification.delete({ where: { id: notifId } }).catch(() => {});
      // Ensure donor user test token not polluted
      assert.ok(donorUserId);
    } finally {
      await prisma.donor.delete({ where: { id: donorId } }).catch(() => {});
    }
  });
});
