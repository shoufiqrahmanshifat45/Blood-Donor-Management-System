import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { app } from '../app.js';
import { prisma } from '../db/prisma.js';
import { getAdminToken } from './testHelper.js';

describe('Bangladesh Location Registry & Member Profile Upgrade Tests', () => {
  const ts = Date.now();
  const phone1 = `+880173${String(ts).slice(-7)}`;
  const email1 = `profile_upgrade_${ts}@example.com`;
  const newEmail1 = `profile_updated_${ts}@example.com`;
  const email2 = `other_member_${ts}@example.com`;

  let token1 = '';
  let userId1 = '';
  let token2 = '';
  let userId2 = '';

  test('GET /api/locations/summary returns verified 8 Divisions, 64 Districts, and 503 Upazilas', async () => {
    const res = await request(app).get('/api/locations/summary');
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.counts.divisions, 8);
    assert.equal(res.body.data.counts.districts, 64);
    assert.equal(res.body.data.counts.upazilas, 503);
    assert.ok(res.body.data.counts.unions >= 4540);
  });

  test('Dependent location endpoints filter Division -> District -> Upazila -> Union accurately', async () => {
    const divRes = await request(app).get('/api/locations/divisions');
    assert.equal(divRes.status, 200);
    assert.equal(divRes.body.data.length, 8);
    const dhakaDiv = divRes.body.data.find((d: any) => d.name === 'Dhaka');
    assert.ok(dhakaDiv);

    const distRes = await request(app).get(`/api/locations/districts?divisionId=${dhakaDiv.id}`);
    assert.equal(distRes.status, 200);
    const dhakaDist = distRes.body.data.find((d: any) => d.name === 'Dhaka');
    assert.ok(dhakaDist);
    assert.equal(dhakaDist.divisionId, dhakaDiv.id);

    const upzRes = await request(app).get(`/api/locations/upazilas?districtId=${dhakaDist.id}`);
    assert.equal(upzRes.status, 200);
    const savar = upzRes.body.data.find((u: any) => u.name === 'Savar');
    assert.ok(savar);

    const unionRes = await request(app).get(`/api/locations/unions?upazilaId=${savar.id}`);
    assert.equal(unionRes.status, 200);
    assert.ok(unionRes.body.data.length > 0);
  });

  test('Member Profile editing: DOB/age sync, Present & Permanent addresses, and hierarchy validation', async () => {
    const reg1 = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Profile Tester', email: email1, password: 'Password123!', phone: phone1 });
    assert.equal(reg1.status, 201);
    token1 = reg1.body.data.token;
    userId1 = reg1.body.data.user.id;

    const reg2 = await request(app)
      .post('/api/auth/register')
      .send({ name: 'Other Member', email: email2, password: 'Password123!' });
    assert.equal(reg2.status, 201);
    token2 = reg2.body.data.token;
    userId2 = reg2.body.data.user.id;

    // 1. Mismatched Division/District rejected (Chattogram division=1, Dhaka district=47)
    const badHierarchy = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        presentAddress: { divisionId: 1, districtId: 47 },
      });
    assert.equal(badHierarchy.status, 400);

    // 2. Direct email edit via PATCH /api/auth/profile rejected for member
    const directEmailAttempt = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token1}`)
      .send({ email: newEmail1 });
    assert.equal(directEmailAttempt.status, 403);

    // 3. Look up Savar dynamically and save full profile with Present + Permanent address
    const dhakaUpzRes = await request(app).get('/api/locations/upazilas?districtId=47');
    const savarUpazila = dhakaUpzRes.body.data.find((u: any) => u.name === 'Savar');
    assert.ok(savarUpazila);

    const saveRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        name: 'Profile Tester Updated',
        dateOfBirth: '1998-05-15',
        gender: 'Male',
        presentAddress: {
          divisionId: 6,
          districtId: 47,
          upazilaId: savarUpazila.id,
          villageArea: 'Bank Colony',
          houseRoad: 'House 12, Road 3',
          postalCode: '1340',
          details: 'Near Enam Medical',
        },
        sameAsPresentAddress: true,
        donor: {
          bloodGroup: 'O+',
          weightKg: 70,
          totalDonations: 2,
          isAvailable: true,
          readyForEmergency: true,
        },
      });

    assert.equal(saveRes.status, 200);
    assert.equal(saveRes.body.data.name, 'Profile Tester Updated');
    assert.equal(saveRes.body.data.dateOfBirth, '1998-05-15');
    assert.equal(saveRes.body.data.presentAddress.districtName, 'Dhaka');
    assert.equal(saveRes.body.data.presentAddress.upazilaName, 'Savar');
    assert.equal(saveRes.body.data.permanentAddress.districtName, 'Dhaka');
    assert.equal(saveRes.body.data.sameAsPresentAddress, true);
    assert.equal(saveRes.body.data.donorProfile.district, 'Dhaka');
    assert.equal(saveRes.body.data.donorProfile.thana, 'Savar');
    assert.ok(saveRes.body.data.donorProfile.age >= 25);

    // 4. Switch to independent Permanent Address (Chattogram -> Chattogram -> Raozan)
    const ctgUpzRes = await request(app).get('/api/locations/upazilas?districtId=8');
    const raozanUpazila = ctgUpzRes.body.data.find((u: any) => u.name === 'Raozan');
    assert.ok(raozanUpazila);

    const indepRes = await request(app)
      .patch('/api/auth/profile')
      .set('Authorization', `Bearer ${token1}`)
      .send({
        sameAsPresentAddress: false,
        permanentAddress: {
          divisionId: 1,
          districtId: 8,
          upazilaId: raozanUpazila.id,
          villageArea: 'Pahartali',
          postalCode: '4340',
        },
      });
    assert.equal(indepRes.status, 200);
    assert.equal(indepRes.body.data.sameAsPresentAddress, false);
    assert.equal(indepRes.body.data.presentAddress.districtName, 'Dhaka');
    assert.equal(indepRes.body.data.permanentAddress.districtName, 'Chattogram');
    assert.equal(indepRes.body.data.permanentAddress.upazilaName, 'Raozan');
  });

  test('Email change workflow enforces duplicate prevention, ownership, single-use code, and admin protection', async () => {
    // 1. Duplicate email rejected
    const dupInit = await request(app)
      .post('/api/auth/email-change/initiate')
      .set('Authorization', `Bearer ${token1}`)
      .send({ newEmail: email2 });
    assert.equal(dupInit.status, 409);

    // 2. Admin / Super Admin protected from member self-service email-change
    const adminToken = await getAdminToken();
    const adminInit = await request(app)
      .post('/api/auth/email-change/initiate')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ newEmail: `blocked_admin_${ts}@example.com` });
    assert.equal(adminInit.status, 403);

    // 3. Member initiates valid email change
    const initRes = await request(app)
      .post('/api/auth/email-change/initiate')
      .set('Authorization', `Bearer ${token1}`)
      .send({ newEmail: newEmail1 });
    assert.equal(initRes.status, 200);
    const challengeId = initRes.body.data.challengeId;
    assert.ok(challengeId);

    const codeRes = await request(app).get(`/api/auth/dev-code/${challengeId}`);
    assert.equal(codeRes.status, 200);
    const code = codeRes.body.code;

    // 4. Ownership check: other member cannot verify token1's challenge
    const hijackRes = await request(app)
      .post('/api/auth/email-change/verify')
      .set('Authorization', `Bearer ${token2}`)
      .send({ challengeId, code });
    assert.equal(hijackRes.status, 403);

    // 5. Valid owner verifies code -> updates existing user & donor without duplicate
    const verifyRes = await request(app)
      .post('/api/auth/email-change/verify')
      .set('Authorization', `Bearer ${token1}`)
      .send({ challengeId, code });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.body.data.user.id, userId1);
    assert.equal(verifyRes.body.data.user.email, newEmail1);

    // 6. Code cannot be reused
    const reuseRes = await request(app)
      .post('/api/auth/email-change/verify')
      .set('Authorization', `Bearer ${token1}`)
      .send({ challengeId, code });
    assert.equal(reuseRes.status, 400);
  });

  test('Cleanup synthetic test records', async () => {
    if (userId1) {
      await prisma.donor.deleteMany({ where: { userId: userId1 } });
      await prisma.user.deleteMany({ where: { id: userId1 } });
    }
    if (userId2) {
      await prisma.user.deleteMany({ where: { id: userId2 } });
    }
    await prisma.donor.deleteMany({ where: { phone: phone1 } });
  });
});
