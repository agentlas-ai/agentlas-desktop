export const PROJECT_TEAM_ROLES_JUDGMENT = {
  kind: "project-team-roles",
  question: "Which listed roles does this project's stated goal directly need? Choose one to four.",
  guidance:
    "Use only the project name and goal. Choose the smallest set of distinct roles that would actually do the stated work. " +
    "Do not add coordination, QA, or support roles unless the goal asks for them. Never choose more than four.",
  maxInputChars: 4_000,
  timeoutMs: 30_000,
  minConfidence: 0.5,
} as const;

export const PROJECT_TEAM_ROLE_FILL_JUDGMENT = {
  kind: "project-team-role-fill",
  question: "Which listed candidate ids can directly perform the named role for this project? Choose zero to two.",
  guidance:
    "Use only the project context, the named role, and each candidate's published name and capability description. " +
    "Prefer specialists that directly do the role's work. An empty selection is correct when no candidate fits the role. Never choose more than two ids.",
  maxInputChars: 24_000,
  timeoutMs: 45_000,
  minConfidence: 0.5,
} as const;
