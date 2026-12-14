/**
 * The Workspaces D1 layer over the users, workspaces and workspace_members tables. The last-owner
 * rule is a condition inside the statement that changes a membership, so a concurrent change cannot
 * slip between the check and the write.
 */

import * as D1Client from "@effect/sql-d1/D1Client";
import { DateTime, Effect, Layer, Option, Schema } from "effect";
import { SqlSchema } from "effect/sql";

import { required } from "#/d1/required.ts";
import { Ids } from "#/idsRef.ts";

import { Workspaces } from "./service.ts";
import {
  LastOwnerError,
  Role,
  User,
  type UserInput,
  type UserProfile,
  UserRole,
  UserEmailTakenError,
  UserMissingError,
  Workspace,
  WorkspaceMember,
} from "./types.ts";

/** A profile field as stored: an empty value is no value. */
const present = (value: string | undefined) =>
  Option.filter(Option.fromUndefinedOr(value), (text) => text !== "");

const ById = Schema.Struct({ id: Schema.String });
const ByMember = Schema.Struct({ wsId: Schema.String, userId: Schema.String });

export const layerWorkspacesD1: Layer.Layer<Workspaces, never, D1Client.D1Client> = Layer.effect(
  Workspaces,
  Effect.gen(function* () {
    const client = yield* D1Client.D1Client;
    // a taken email inserts no row
    const insertUser = SqlSchema.findOneOption({
      Request: User,
      Result: User,
      execute: (row) =>
        client`INSERT INTO users ${client.insert([row])}
        ON CONFLICT (email) DO NOTHING
        RETURNING *`,
    });

    const selectUser = SqlSchema.findOneOption({
      Request: ById,
      Result: User,
      execute: ({ id }) => client`SELECT * FROM users WHERE id = ${id}`,
    });

    const selectUserByEmail = SqlSchema.findOneOption({
      Request: Schema.Struct({ email: Schema.String }),
      Result: User,
      execute: ({ email }) => client`SELECT * FROM users WHERE email = ${email}`,
    });

    const updateProfile = SqlSchema.findOne({
      Request: Schema.Struct({
        id: Schema.String,
        name: Schema.NullOr(Schema.String),
        picture: Schema.NullOr(Schema.String),
      }),
      Result: User,
      execute: ({ id, name, picture }) =>
        client`UPDATE users
        SET name = ${name}, picture = ${picture}
        WHERE id = ${id}
        RETURNING *`,
    });

    const updateRole = SqlSchema.findOne({
      Request: Schema.Struct({ id: Schema.String, role: UserRole }),
      Result: User,
      execute: ({ id, role }) =>
        client`UPDATE users SET role = ${role} WHERE id = ${id} RETURNING *`,
    });

    const insertWorkspace = SqlSchema.void({
      Request: Schema.Struct({ workspace: Workspace, owner: WorkspaceMember }),
      execute: ({ workspace, owner }) =>
        client.batch([
          client`INSERT INTO workspaces ${client.insert([workspace])}`,
          client`INSERT INTO workspace_members ${client.insert([owner])}`,
        ]),
    });

    const markDeleted = SqlSchema.findOneOption({
      Request: Schema.Struct({
        id: Schema.String,
        deletedAt: Schema.DateTimeUtcFromString,
        deletedBy: Schema.String,
      }),
      Result: ById,
      execute: ({ id, deletedAt, deletedBy }) =>
        client`UPDATE workspaces
        SET deletedAt = ${deletedAt}, deletedBy = ${deletedBy}
        WHERE id = ${id} AND deletedAt IS NULL
        RETURNING id`,
    });

    const selectMemberWorkspaces = SqlSchema.findAll({
      Request: Schema.Struct({ userId: Schema.String }),
      Result: Schema.Struct({ ...Workspace.fields, memberRole: Role }),
      execute: ({ userId }) =>
        client`SELECT w.*, m.role AS memberRole
        FROM workspace_members m JOIN workspaces w ON w.id = m.wsId
        WHERE m.userId = ${userId} AND w.deletedAt IS NULL
        ORDER BY w.createdAt`,
    });

    const selectMembers = SqlSchema.findAll({
      Request: Schema.Struct({ wsId: Schema.String }),
      Result: WorkspaceMember,
      execute: ({ wsId }) =>
        client`SELECT * FROM workspace_members WHERE wsId = ${wsId} ORDER BY createdAt`,
    });

    const selectMember = SqlSchema.findOneOption({
      Request: ByMember,
      Result: WorkspaceMember,
      execute: ({ wsId, userId }) =>
        client`SELECT * FROM workspace_members WHERE wsId = ${wsId} AND userId = ${userId}`,
    });

    // only a member of a workspace that is not deleted has a role here
    const selectAccess = SqlSchema.findOneOption({
      Request: ByMember,
      Result: Schema.Struct({ role: Role }),
      execute: ({ wsId, userId }) =>
        client`SELECT m.role
        FROM workspace_members m JOIN workspaces w ON w.id = m.wsId
        WHERE m.wsId = ${wsId} AND m.userId = ${userId} AND w.deletedAt IS NULL`,
    });

    // demoting the last owner updates no row
    const upsertMember = SqlSchema.findOneOption({
      Request: WorkspaceMember,
      Result: WorkspaceMember,
      execute: (row) =>
        client`INSERT INTO workspace_members ${client.insert([row])}
        ON CONFLICT (wsId, userId) DO UPDATE SET role = excluded.role
        WHERE excluded.role = 'owner' OR workspace_members.role <> 'owner'
          OR (SELECT count(*) FROM workspace_members
            WHERE wsId = ${row.wsId} AND role = 'owner') > 1
        RETURNING *`,
    });

    // removing the last owner deletes no row
    const deleteMember = SqlSchema.findOneOption({
      Request: ByMember,
      Result: Schema.Struct({ role: Role }),
      execute: ({ wsId, userId }) =>
        client`DELETE FROM workspace_members
        WHERE wsId = ${wsId} AND userId = ${userId}
          AND (role <> 'owner' OR (SELECT count(*) FROM workspace_members
            WHERE wsId = ${wsId} AND role = 'owner') > 1)
        RETURNING role`,
    });

    const createUser = Effect.fn("Workspaces.createUser")(function* (data: UserInput) {
      const ids = yield* Ids;
      const user = new User({
        id: ids.next(),
        email: data.email,
        name: present(data.name),
        picture: present(data.picture),
        role: "writer",
        createdAt: yield* DateTime.now,
      });
      const inserted = yield* Effect.orDie(insertUser(user));
      if (Option.isNone(inserted)) {
        return yield* Effect.fail(new UserEmailTakenError({ email: data.email }));
      }
      return inserted.value;
    });

    const findUser = Effect.fn("Workspaces.findUser")((id: string) =>
      Effect.orDie(selectUser({ id })),
    );

    const findUserByEmail = Effect.fn("Workspaces.findUserByEmail")((email: string) =>
      Effect.orDie(selectUserByEmail({ email })),
    );

    const missing = (userId: string) => () => new UserMissingError({ userId });

    const updateUser = Effect.fn("Workspaces.updateUser")((id: string, changes: UserProfile) =>
      required(
        updateProfile({
          id,
          name: Option.getOrNull(present(changes.name)),
          picture: Option.getOrNull(present(changes.picture)),
        }),
        missing(id),
      ),
    );

    const setUserRole = Effect.fn("Workspaces.setUserRole")((id: string, role: UserRole) =>
      required(updateRole({ id, role }), missing(id)),
    );

    const createWorkspace = Effect.fn("Workspaces.createWorkspace")(function* (
      name: string,
      createdBy: string,
    ) {
      const ids = yield* Ids;
      const createdAt = yield* DateTime.now;
      const workspace = new Workspace({
        id: ids.next(),
        name,
        createdBy,
        createdAt,
        deletedAt: Option.none(),
        deletedBy: Option.none(),
      });
      const owner = new WorkspaceMember({
        wsId: workspace.id,
        userId: createdBy,
        role: "owner",
        createdAt,
      });
      yield* Effect.orDie(insertWorkspace({ workspace, owner }));
      return workspace;
    });

    const deleteWorkspace = Effect.fn("Workspaces.deleteWorkspace")(function* (
      wsId: string,
      deletedBy: string,
    ) {
      const deletedAt = yield* DateTime.now;
      const row = yield* Effect.orDie(markDeleted({ id: wsId, deletedAt, deletedBy }));
      return Option.isSome(row);
    });

    const listWorkspacesForUser = Effect.fn("Workspaces.listWorkspacesForUser")((userId: string) =>
      selectMemberWorkspaces({ userId }).pipe(
        Effect.map((rows) =>
          rows.map(({ memberRole, ...fields }) => ({
            workspace: new Workspace(fields),
            role: memberRole,
          })),
        ),
        Effect.orDie,
      ),
    );

    const listMembers = Effect.fn("Workspaces.listMembers")((wsId: string) =>
      Effect.orDie(selectMembers({ wsId })),
    );

    const addMember = Effect.fn("Workspaces.addMember")(function* (
      wsId: string,
      userId: string,
      role: Role,
    ) {
      const member = new WorkspaceMember({ wsId, userId, role, createdAt: yield* DateTime.now });
      const row = yield* Effect.orDie(upsertMember(member));
      if (Option.isNone(row)) return yield* Effect.fail(new LastOwnerError({ wsId }));
      return row.value;
    });

    const removeMember = Effect.fn("Workspaces.removeMember")(function* (
      wsId: string,
      userId: string,
    ) {
      const removed = yield* Effect.orDie(deleteMember({ wsId, userId }));
      if (Option.isSome(removed)) return true;
      // nothing was deleted: either not a member, or the last owner
      const member = yield* Effect.orDie(selectMember({ wsId, userId }));
      if (Option.exists(member, ({ role }) => role === "owner")) {
        return yield* Effect.fail(new LastOwnerError({ wsId }));
      }
      return false;
    });

    const hasAccess = Effect.fn("Workspaces.hasAccess")(function* (
      wsId: string,
      userId: string,
      role?: Role,
    ) {
      const access = yield* Effect.orDie(selectAccess({ wsId, userId }));
      if (Option.isNone(access)) return false;
      // owner satisfies an editor requirement
      return role !== "owner" || access.value.role === "owner";
    });

    return Workspaces.of({
      createUser,
      findUser,
      findUserByEmail,
      updateUser,
      setUserRole,
      createWorkspace,
      deleteWorkspace,
      listWorkspacesForUser,
      addMember,
      removeMember,
      listMembers,
      hasAccess,
    });
  }),
);
