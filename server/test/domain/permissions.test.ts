import { describe, expect, it } from "vitest";
import { can, permissionsFor, type Action, type TicketAccess } from "../../src/domain/permissions.js";
import type { Actor } from "../../src/domain/types.js";

const supervisor: Actor = { id: 1, role: "supervisor" };
const assignee: Actor = { id: 2, role: "agent" };
const collaborator: Actor = { id: 3, role: "agent" };
const outsider: Actor = { id: 4, role: "agent" };

const ticket: TicketAccess = { assigneeId: 2, collaboratorIds: [3], archived: false };
const unassigned: TicketAccess = { assigneeId: null, collaboratorIds: [], archived: false };
const archived: TicketAccess = { ...ticket, archived: true };

// Who may do what on an active ticket assigned to `assignee` with one collaborator.
const MATRIX: [Action, supervisor: boolean, assignee: boolean, collaborator: boolean, outsider: boolean][] = [
  ["view", true, true, true, false],
  ["edit", true, true, true, false],
  ["changeStatus", true, true, true, false],
  ["close", true, false, false, false],
  ["reply", true, true, true, false],
  ["assign", true, false, false, false],
  ["claim", false, false, false, false],
  ["addCollaborator", true, true, true, false],
  ["removeCollaborator", true, true, false, false],
  ["archive", true, true, true, false],
  ["restore", true, true, true, false],
  ["acknowledgeAlert", true, true, false, false],
];

describe("can", () => {
  it.each(MATRIX)("%s: supervisor=%s assignee=%s collaborator=%s outsider=%s", (action, ...expected) => {
    const actual = [supervisor, assignee, collaborator, outsider].map((a) => can(a, action, ticket).ok);
    expect(actual).toEqual(expected);
  });

  it("lets any agent see and claim an unassigned ticket, but not a supervisor claim it", () => {
    expect(can(outsider, "view", unassigned).ok).toBe(true);
    expect(can(outsider, "claim", unassigned).ok).toBe(true);
    expect(can(supervisor, "claim", unassigned).ok).toBe(false);
  });

  it("stops an agent reassigning a ticket away from themselves", () => {
    expect(can(assignee, "assign", ticket)).toEqual({ ok: false, reason: "Only supervisors can reassign tickets." });
  });

  it("refuses changes to an archived ticket, for supervisors too, until it is restored", () => {
    expect(can(supervisor, "changeStatus", archived)).toMatchObject({ ok: false, reason: expect.stringContaining("Restore it first") });
    expect(can(assignee, "reply", archived).ok).toBe(false);
    expect(can(assignee, "view", archived).ok).toBe(true);
    expect(can(assignee, "restore", archived).ok).toBe(true);
  });

  it("flattens to the booleans the client uses", () => {
    expect(permissionsFor(collaborator, ticket)).toMatchObject({ reply: true, close: false, assign: false });
  });
});
