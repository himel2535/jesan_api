import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { todayIn } from '../src/core/common/business-time';
import { hasDatabase } from './database';
import { TestApp, TestData, createTestApp, get, login, runSeed, send } from './helpers';
import type { Cookies } from './helpers';

vi.hoisted(() => {
  process.env['LOGIN_RATE_LIMIT'] = '100000';
});

interface DesignationBody {
  id: string;
  nameEn: string;
  nameBn: string;
  sortOrder: number;
  isActive: boolean;
  employeeCount: number;
  version: number;
}
interface EmployeeBody {
  id: string;
  code: string;
  name: string;
  phone: string | null;
  designation: { id: string; nameEn: string; nameBn: string };
  user: { id: string; name: string } | null;
  monthlySalary?: string;
  joiningDate: string;
  isActive: boolean;
  inactiveReason: string | null;
  version: number;
}
interface SalaryChangeBody {
  id: string;
  effectiveFrom: string;
  previousAmount: string | null;
  amount: string;
  reason: string | null;
}
interface Impact {
  key: string;
  label: string;
  before?: unknown;
  after?: unknown;
  note?: string;
}
interface RequestBody {
  id: string;
  status: string;
  impact: Impact[];
}
interface ListBody<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
}
interface ErrorBody {
  code: string;
  field?: string;
  message: string;
}

const TODAY = todayIn('Asia/Dhaka');

describe.skipIf(!hasDatabase)('employees, designations and the salary history', () => {
  let t: TestApp;
  let data: TestData;
  let shop: { id: string; slug: string };
  let other: { id: string; slug: string };
  const as: Record<string, Cookies> = {};
  let manager: string;
  let driver: string;

  const who = (name: string) => as[name] ?? {};
  const path = (suffix: string, slug = shop.slug) => `/b/${slug}/${suffix}`;

  const post = (who_: string, suffix: string, body: object, slug = shop.slug) =>
    send(t.server, 'post', path(suffix, slug), who(who_), body);
  const patch = (who_: string, suffix: string, body: object, slug = shop.slug) =>
    send(t.server, 'patch', path(suffix, slug), who(who_), body);
  const read = (who_: string, suffix: string, slug = shop.slug) =>
    get(t.server, path(suffix, slug), who(who_));

  async function member(name: string, roleKey: string | null, businessId = shop.id) {
    const user = await data.createUser({ name, isPlatformOwner: roleKey === null });
    if (roleKey) await data.giveAccess(user.id, businessId, roleKey);
    as[name] = (await login(t.server, user.email ?? '', user.password)).cookies;
    return user;
  }

  const designations = async (who_ = 'owner', query = '', slug = shop.slug) =>
    (await read(who_, `employee-designations${query}`, slug).expect(200)).body as {
      items: DesignationBody[];
    };

  async function employee(who_: string, body: object = {}, slug = shop.slug) {
    return (
      await post(
        who_,
        'employees',
        { name: 'Karim', designationId: manager, ...body },
        slug,
      ).expect(201)
    ).body as EmployeeBody;
  }

  beforeAll(async () => {
    await runSeed();
    t = await createTestApp();
    data = new TestData(t);
    shop = await data.createBusiness('payroll');
    other = await data.createBusiness('payroll-other');
    await member('owner', null);
    await member('manager', 'manager');
    await member('accountant', 'accountant');
    await member('salesman', 'salesman');
    await member('otherManager', 'manager', other.id);
    // Designations are the business's own data: nothing is seeded, the business adds them.
    manager = (
      (await post('manager', 'employee-designations', {
        nameEn: 'Manager',
        nameBn: 'ম্যানেজার',
        sortOrder: 1,
      }).expect(201)) as { body: DesignationBody }
    ).body.id;
    driver = (
      (await post('manager', 'employee-designations', {
        nameEn: 'Driver',
        nameBn: 'ড্রাইভার',
        sortOrder: 2,
      }).expect(201)) as { body: DesignationBody }
    ).body.id;
  });

  afterAll(async () => {
    await data.cleanup();
    await t.app.close();
  });

  describe('designations', () => {
    it('are the business’s own data, with no money on them', async () => {
      const items = (await designations('owner', '?sort=name')).items;
      expect(items.map((row) => row.nameEn)).toEqual(['Manager', 'Driver']);
      expect(items[0]).toMatchObject({ nameBn: 'ম্যানেজার', isActive: true, version: 1 });
      // A designation carries no salary field at all.
      expect(items[0]).not.toHaveProperty('monthlySalary');
    });

    it('refuses a duplicate name in the same business but allows it in another', async () => {
      const clash = (await post('manager', 'employee-designations', {
        nameEn: 'Manager',
        nameBn: 'আরেক ম্যানেজার',
      }).expect(409)) as { body: ErrorBody };
      expect(clash.body).toMatchObject({ code: 'EMPLOYEE_DESIGNATION_DUPLICATE', field: 'nameEn' });
      await post(
        'otherManager',
        'employee-designations',
        {
          nameEn: 'Manager',
          nameBn: 'ম্যানেজার',
        },
        other.slug,
      ).expect(201);
    });

    it('lets a manager rename one but needs employee.deactivate with a reason to turn it off', async () => {
      const created = (
        (await post('manager', 'employee-designations', {
          nameEn: 'Guard',
          nameBn: 'দারোয়ান',
        }).expect(201)) as { body: DesignationBody }
      ).body;
      const renamed = (
        (await patch('manager', `employee-designations/${created.id}`, {
          nameEn: 'Night guard',
        }).expect(200)) as { body: DesignationBody }
      ).body;
      expect(renamed).toMatchObject({ nameEn: 'Night guard', version: 2 });

      // A manager does not hold employee.deactivate by default.
      await patch('manager', `employee-designations/${created.id}`, {
        isActive: false,
        reason: 'not needed',
      }).expect(403);
      // The owner must still say why.
      const noReason = (await patch('owner', `employee-designations/${created.id}`, {
        isActive: false,
      }).expect(400)) as { body: ErrorBody };
      expect(noReason.body).toMatchObject({ code: 'REASON_REQUIRED', field: 'reason' });
      await patch('owner', `employee-designations/${created.id}`, {
        isActive: false,
        reason: 'post closed',
      }).expect(200);
      // An inactive designation cannot take a new person.
      const refused = (await post('manager', 'employees', {
        name: 'Rahim',
        designationId: created.id,
      }).expect(400)) as { body: ErrorBody };
      expect(refused.body).toMatchObject({
        code: 'EMPLOYEE_DESIGNATION_NOT_FOUND_OR_INACTIVE',
        field: 'designationId',
      });
    });

    it('counts the active people on each designation without a relation count', async () => {
      await employee('manager', { name: 'Counted One', designationId: driver });
      const items = (await designations('owner', '?sort=name')).items;
      expect(items.find((row) => row.nameEn === 'Driver')?.employeeCount).toBeGreaterThanOrEqual(1);
    });
  });

  describe('employees', () => {
    it('gives a code, defaults the joining date and starts the salary history', async () => {
      const created = await employee('owner', { name: 'Code Test', monthlySalary: '50000' });
      expect(created).toMatchObject({
        name: 'Code Test',
        monthlySalary: '50000.00',
        joiningDate: TODAY,
        isActive: true,
        version: 1,
      });
      expect(created.code).toMatch(/^EMP-\d{4}$/);
      expect(created.designation).toMatchObject({ nameEn: 'Manager' });

      // The first history row says what the pay started at; previousAmount marks it as first.
      const history = (await read('owner', `employees/${created.id}/salary-history`).expect(200))
        .body as ListBody<SalaryChangeBody>;
      expect(history.total).toBe(1);
      expect(history.items[0]).toMatchObject({
        amount: '50000.00',
        previousAmount: null,
        reason: null,
        effectiveFrom: TODAY,
      });
    });

    it('puts the SAME designation on different pay: the salary is the person’s', async () => {
      const first = await employee('owner', { name: 'Manager One', monthlySalary: '50000' });
      const second = await employee('owner', { name: 'Manager Two', monthlySalary: '62000' });
      expect(first.designation.id).toBe(second.designation.id);
      expect([first.monthlySalary, second.monthlySalary]).toEqual(['50000.00', '62000.00']);
    });

    it('lets a manager add someone with no salary, but not set one', async () => {
      const created = await employee('manager', { name: 'No Salary Yet' });
      expect(created.monthlySalary).toBe('0.00');
      // A manager holds employee.salary.view by default, so this one may set it.
      await data.revoke(shop.id, 'manager', 'employee.salary.view');
      await post('manager', 'employees', {
        name: 'Refused',
        designationId: manager,
        monthlySalary: '1000',
      }).expect(403);
      await data.grant(shop.id, 'manager', 'employee.salary.view');
    });

    it('hides the salary from anyone without employee.salary.view', async () => {
      const created = await employee('owner', { name: 'Hidden Pay', monthlySalary: '40000' });
      // A salesman may not even see the list.
      await read('salesman', 'employees').expect(403);
      // A manager without the pay permission sees the person but no salary field at all.
      await data.revoke(shop.id, 'manager', 'employee.salary.view');
      const seen = (await read('manager', `employees/${created.id}`).expect(200))
        .body as EmployeeBody;
      expect(seen.name).toBe('Hidden Pay');
      expect(seen).not.toHaveProperty('monthlySalary');
      // The history is behind the same permission.
      await read('manager', `employees/${created.id}/salary-history`).expect(403);
      await data.grant(shop.id, 'manager', 'employee.salary.view');
      const withPay = (await read('manager', `employees/${created.id}`).expect(200))
        .body as EmployeeBody;
      expect(withPay.monthlySalary).toBe('40000.00');
    });

    it('hides the monthly salary bill on the summary the same way', async () => {
      const full = (await read('owner', 'employees/summary').expect(200)).body as {
        employeeCount: number;
        activeCount: number;
        monthlySalaryTotal?: string;
      };
      expect(full.monthlySalaryTotal).toBeDefined();
      expect(full.activeCount).toBeGreaterThan(0);
      await data.revoke(shop.id, 'manager', 'employee.salary.view');
      const limited = (await read('manager', 'employees/summary').expect(200)).body as {
        employeeCount: number;
        monthlySalaryTotal?: string;
      };
      expect(limited.employeeCount).toBeGreaterThan(0);
      expect(limited).not.toHaveProperty('monthlySalaryTotal');
      await data.grant(shop.id, 'manager', 'employee.salary.view');
    });

    it('refuses a duplicate phone number and a user from another business', async () => {
      await employee('owner', { name: 'Phoned', phone: '01711000001' });
      const clash = (await post('owner', 'employees', {
        name: 'Same Phone',
        designationId: manager,
        phone: '01711000001',
      }).expect(409)) as { body: ErrorBody };
      expect(clash.body).toMatchObject({ code: 'EMPLOYEE_PHONE_DUPLICATE', field: 'phone' });

      const stranger = await data.createUser({ name: 'Stranger' });
      const refused = (await post('owner', 'employees', {
        name: 'Linked',
        designationId: manager,
        userId: stranger.id,
      }).expect(400)) as { body: ErrorBody };
      expect(refused.body).toMatchObject({ code: 'EMPLOYEE_USER_NOT_FOUND', field: 'userId' });
    });

    it('links at most one employee to a user of this business', async () => {
      const user = await data.createUser({ name: 'Signed In' });
      await data.giveAccess(user.id, shop.id, 'salesman');
      const linked = await employee('owner', { name: 'Signed In', userId: user.id });
      expect(linked.user).toMatchObject({ id: user.id, name: 'Signed In' });
      const again = (await post('owner', 'employees', {
        name: 'Twice',
        designationId: manager,
        userId: user.id,
      }).expect(409)) as { body: ErrorBody };
      expect(again.body).toMatchObject({ code: 'EMPLOYEE_USER_DUPLICATE', field: 'userId' });
    });

    it('searches by name, phone and code and filters by designation', async () => {
      const found = await employee('owner', {
        name: 'Searchable Person',
        phone: '01711000002',
        designationId: driver,
      });
      const byName = (await read('owner', 'employees?search=Searchable').expect(200))
        .body as ListBody<EmployeeBody>;
      expect(byName.items.map((row) => row.id)).toContain(found.id);
      const byPhone = (await read('owner', 'employees?search=01711000002').expect(200))
        .body as ListBody<EmployeeBody>;
      expect(byPhone.items.map((row) => row.id)).toContain(found.id);
      const byCode = (await read('owner', `employees?search=${found.code}`).expect(200))
        .body as ListBody<EmployeeBody>;
      expect(byCode.items.map((row) => row.id)).toContain(found.id);
      const byDesignation = (
        await read('owner', `employees?designationId=${driver}&search=Searchable`).expect(200)
      ).body as ListBody<EmployeeBody>;
      expect(byDesignation.items.map((row) => row.id)).toContain(found.id);
      const wrongDesignation = (
        await read('owner', `employees?designationId=${manager}&search=Searchable`).expect(200)
      ).body as ListBody<EmployeeBody>;
      expect(wrongDesignation.items.map((row) => row.id)).not.toContain(found.id);
    });

    it('lists ten rows at a time', async () => {
      const page = (await read('owner', 'employees').expect(200)).body as ListBody<EmployeeBody>;
      expect(page.pageSize).toBe(10);
      expect(page.items.length).toBeLessThanOrEqual(10);
    });

    it('keeps one business’s people away from another', async () => {
      const mine = await employee('owner', { name: 'Mine Only' });
      // Another business's manager cannot read it, and it is not in their list.
      await read('otherManager', `employees/${mine.id}`, other.slug).expect(404);
      const theirs = (await read('otherManager', 'employees', other.slug).expect(200))
        .body as ListBody<EmployeeBody>;
      expect(theirs.items.map((row) => row.id)).not.toContain(mine.id);
      // An id of another business reads exactly like one that does not exist.
      const missing = (await read(
        'otherManager',
        'employees/00000000-0000-7000-8000-000000000000',
        other.slug,
      ).expect(404)) as { body: ErrorBody };
      const foreign = (await read('otherManager', `employees/${mine.id}`, other.slug).expect(
        404,
      )) as { body: ErrorBody };
      expect(foreign.body.code).toBe(missing.body.code);
      expect(foreign.body.message).toBe(missing.body.message);
    });

    it('changes contact details on their own, and refuses an empty change', async () => {
      const created = await employee('owner', { name: 'Detail Test' });
      const updated = (
        (await patch('manager', `employees/${created.id}`, {
          name: 'Detail Test II',
          phone: '01711000003',
          address: 'Mirpur',
          designationId: driver,
        }).expect(200)) as { body: EmployeeBody }
      ).body;
      expect(updated).toMatchObject({
        name: 'Detail Test II',
        phone: '01711000003',
        version: 2,
      });
      expect(updated.designation.nameEn).toBe('Driver');
      const nothing = (await patch('manager', `employees/${created.id}`, {
        name: 'Detail Test II',
      }).expect(400)) as { body: ErrorBody };
      expect(nothing.body.code).toBe('NOTHING_TO_CHANGE');
      // A salesman may not change anyone.
      await patch('salesman', `employees/${created.id}`, { name: 'Nope' }).expect(403);
    });
  });

  describe('the agreed salary and its history', () => {
    it('records what it became, what it was, from when and why', async () => {
      const person = await employee('owner', { name: 'Raise Me', monthlySalary: '50000' });
      const raised = (
        (await post('owner', `employees/${person.id}/salary`, {
          monthlySalary: '55000',
          reason: 'yearly raise',
          effectiveFrom: TODAY,
        }).expect(201)) as { body: EmployeeBody }
      ).body;
      expect(raised).toMatchObject({ monthlySalary: '55000.00', version: 2 });

      const history = (await read('owner', `employees/${person.id}/salary-history`).expect(200))
        .body as ListBody<SalaryChangeBody>;
      expect(history.total).toBe(2);
      // Newest first: the raise, then the row the person started on.
      expect(history.items[0]).toMatchObject({
        amount: '55000.00',
        previousAmount: '50000.00',
        reason: 'yearly raise',
        effectiveFrom: TODAY,
      });
      expect(history.items[1]).toMatchObject({ amount: '50000.00', previousAmount: null });
    });

    it('needs a reason, and employee.salary.edit to do it directly', async () => {
      const person = await employee('owner', { name: 'Reasoned', monthlySalary: '30000' });
      await post('owner', `employees/${person.id}/salary`, { monthlySalary: '31000' }).expect(400);
      // A manager sees pay but may not change it: owner level by default.
      await post('manager', `employees/${person.id}/salary`, {
        monthlySalary: '31000',
        reason: 'trying',
      }).expect(403);
      // Nothing was written.
      const history = (await read('owner', `employees/${person.id}/salary-history`).expect(200))
        .body as ListBody<SalaryChangeBody>;
      expect(history.total).toBe(1);
    });

    it('refuses an amount that is not money, and a negative one', async () => {
      const person = await employee('owner', { name: 'Bad Amount', monthlySalary: '10000' });
      for (const monthlySalary of ['-5000', 'abc', '10.5.5']) {
        await post('owner', `employees/${person.id}/salary`, {
          monthlySalary,
          reason: 'testing',
        }).expect(400);
      }
    });

    it('keeps the history even when the same amount is set again', async () => {
      const person = await employee('owner', { name: 'Same Again', monthlySalary: '20000' });
      const nothing = (await post('owner', `employees/${person.id}/salary`, {
        monthlySalary: '20000',
        reason: 'no change',
      }).expect(400)) as { body: ErrorBody };
      expect(nothing.body.code).toBe('NOTHING_TO_CHANGE');
    });
  });

  describe('leaving and coming back', () => {
    it('deactivates with a reason kept on the row, never deletes', async () => {
      const person = await employee('owner', { name: 'Leaver', monthlySalary: '25000' });
      // A manager does not hold employee.deactivate by default.
      await post('manager', `employees/${person.id}/deactivate`, { reason: 'left' }).expect(403);
      await post('owner', `employees/${person.id}/deactivate`, {}).expect(400);
      const gone = (
        (await post('owner', `employees/${person.id}/deactivate`, {
          reason: 'left for another job',
        }).expect(201)) as { body: EmployeeBody }
      ).body;
      expect(gone).toMatchObject({
        isActive: false,
        inactiveReason: 'left for another job',
        version: 2,
      });
      // Still there, just inactive.
      const inactive = (await read('owner', 'employees?active=false').expect(200))
        .body as ListBody<EmployeeBody>;
      expect(inactive.items.map((row) => row.id)).toContain(person.id);

      const back = (
        (await post('owner', `employees/${person.id}/activate`, {
          reason: 'came back',
        }).expect(201)) as { body: EmployeeBody }
      ).body;
      expect(back).toMatchObject({ isActive: true, inactiveReason: null, version: 3 });
    });

    it('leaves someone inactive out of the monthly salary bill', async () => {
      const before = (await read('owner', 'employees/summary').expect(200)).body as {
        activeCount: number;
        monthlySalaryTotal?: string;
      };
      const person = await employee('owner', { name: 'Billed', monthlySalary: '11000' });
      const withPerson = (await read('owner', 'employees/summary').expect(200)).body as {
        monthlySalaryTotal?: string;
      };
      expect(Number(withPerson.monthlySalaryTotal)).toBeCloseTo(
        Number(before.monthlySalaryTotal) + 11000,
        2,
      );
      await post('owner', `employees/${person.id}/deactivate`, { reason: 'left' }).expect(201);
      const after = (await read('owner', 'employees/summary').expect(200)).body as {
        monthlySalaryTotal?: string;
      };
      expect(after.monthlySalaryTotal).toBe(before.monthlySalaryTotal);
    });
  });

  describe('a staff member asks instead', () => {
    const approve = (who_: string, id: string) =>
      send(t.server, 'post', path(`change-requests/${id}/approve`), who(who_));

    it('lets a manager request a raise and writes the history once approved', async () => {
      const person = await employee('owner', { name: 'Asked For', monthlySalary: '18000' });
      const asked = (
        (await post('manager', 'change-requests', {
          entityType: 'employee',
          entityId: person.id,
          kind: 'edit',
          reason: 'he now also drives the van',
          proposedChange: { monthlySalary: '21000' },
        }).expect(201)) as { body: RequestBody }
      ).body;
      expect(asked.impact.find((line) => line.key === 'employee.monthlySalary')).toMatchObject({
        before: '18000.00',
        after: '21000.00',
      });

      await approve('owner', asked.id).expect(200);
      const now = (await read('owner', `employees/${person.id}`).expect(200)).body as EmployeeBody;
      expect(now).toMatchObject({ monthlySalary: '21000.00', version: 2 });

      // The approved request leaves the same history row a direct change would.
      const history = (await read('owner', `employees/${person.id}/salary-history`).expect(200))
        .body as ListBody<SalaryChangeBody>;
      expect(history.total).toBe(2);
      expect(history.items[0]).toMatchObject({
        amount: '21000.00',
        previousAmount: '18000.00',
        reason: 'he now also drives the van',
        effectiveFrom: TODAY,
      });
    });

    it('lets a manager request a deactivation and keeps the reason on the row', async () => {
      const person = await employee('owner', { name: 'Asked Gone', monthlySalary: '9000' });
      const asked = (
        (await post('manager', 'change-requests', {
          entityType: 'employee',
          entityId: person.id,
          kind: 'edit',
          reason: 'stopped coming to work',
          proposedChange: { isActive: false },
        }).expect(201)) as { body: RequestBody }
      ).body;
      await approve('owner', asked.id).expect(200);
      const now = (await read('owner', `employees/${person.id}`).expect(200)).body as EmployeeBody;
      expect(now).toMatchObject({ isActive: false, inactiveReason: 'stopped coming to work' });
    });

    it('refuses a request on another business’s person', async () => {
      const mine = await employee('owner', { name: 'Not Yours' });
      await send(t.server, 'post', path('change-requests', other.slug), who('otherManager'), {
        entityType: 'employee',
        entityId: mine.id,
        kind: 'edit',
        reason: 'trying',
        proposedChange: { monthlySalary: '1' },
      }).expect(404);
    });

    it('turns a request stale once the salary moves under it', async () => {
      const person = await employee('owner', { name: 'Stale Ask', monthlySalary: '12000' });
      const asked = (
        (await post('manager', 'change-requests', {
          entityType: 'employee',
          entityId: person.id,
          kind: 'edit',
          reason: 'asked first',
          proposedChange: { monthlySalary: '13000' },
        }).expect(201)) as { body: RequestBody }
      ).body;
      // The owner sets the pay directly in the meantime: the version moves.
      await post('owner', `employees/${person.id}/salary`, {
        monthlySalary: '14000',
        reason: 'decided myself',
      }).expect(201);
      const stale = (await approve('owner', asked.id).expect(409)) as { body: ErrorBody };
      expect(stale.body.code).toBe('STALE_REQUEST');
    });
  });
});
