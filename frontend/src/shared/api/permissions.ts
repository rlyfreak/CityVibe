import type { CurrentUserDto, RevisionStatus, Role } from "./types";

export const hasRole = (user: CurrentUserDto | undefined, ...roles: Role[]) =>
  user?.roles.some(role => roles.includes(role)) ?? false;

const ownsDraft = (user?: CurrentUserDto, authorId?: string | null) =>
  hasRole(user, "Editor") && !!authorId && user?.id === authorId;

export const can = {
  author: (user?: CurrentUserDto) => hasRole(user, "Editor"),
  editDraft: ownsDraft,
  submit: ownsDraft,
  moderate: (user?: CurrentUserDto) => hasRole(user, "Moderator"),
  queue: (user?: CurrentUserDto) => hasRole(user, "Moderator"),
  suspend: (user?: CurrentUserDto) => hasRole(user, "Moderator", "Admin"),
  restore: (user?: CurrentUserDto, authorId?: string) =>
    hasRole(user, "Moderator") && (!authorId || user?.id !== authorId),
  audit: (user?: CurrentUserDto) => hasRole(user, "Moderator", "Admin"),
  // Existing demo operations have no live API.
  remove: (user?: CurrentUserDto) => hasRole(user, "Admin"),
  reset: (user?: CurrentUserDto) => hasRole(user, "Admin"),
};

export function availableActions(
  status: RevisionStatus | null,
  user: CurrentUserDto | undefined,
  isAuthor: boolean,
): string[] {
  if (status === "DRAFT" && isAuthor && can.submit(user, user?.id)) return ["submit"];
  if (!can.moderate(user)) return [];

  switch (status) {
    case "PENDING_REVIEW": return ["take"];
    case "UNDER_REVIEW": return isAuthor ? ["needs-info", "reject"] : ["approve", "needs-info", "reject"];
    case "APPROVED": return isAuthor ? [] : ["publish"];
    default: return [];
  }
}
