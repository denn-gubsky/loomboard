// The app's English text: the source every other language is checked
// against. A pack is typed `AppMessages`, so a key missing from one fails the
// typecheck. An entry is a string, or a function where the text takes values;
// a template with {name} marks takes elements through rich() (i18n/rich.ts).
// The chat has its own packs (src/chat/i18n); this one is the rest of the app.
//
// No React here: the pure libs import this file directly.

export const en = {
  shell: {
    connecting: "Connecting to loomcycle…",
    emptyChat: "Start a new chat or pick one from the sidebar.",
    resizeDocPanel: "Resize the document panel",
    resizeAppPanel: "Resize the app panel",
  },
  common: {
    cancel: "Cancel",
    tryAgain: "Try again",
  },
  chats: {
    newChat: "New chat",
    chat: "Chat",
    untitled: "Untitled chat",
    loading: "Loading chats…",
    noMatches: "No matching chats.",
    hiddenByAgents: "No chat agents here — tick “All agents” to show other sessions.",
    noArchived: "No archived chats.",
    none: "No conversations yet.",
    showActive: "Show active chats",
    showArchived: "Show archived chats",
    active: "Active",
    archived: "Archived",
    allAgents: "All agents",
    allAgentsTitle: "Also list sessions run by non-chat agents (teams, boards, tools)",
    restore: "Restore chat",
    archive: "Archive chat",
    delete: "Delete chat",
    confirmTitle: (action: string) => `Confirm — ${action}`,
    confirmLabel: (action: string) => `Confirm ${action}`,
    rename: "Rename chat",
    titleLabel: "Chat title",
    save: "Save",
    search: "Search chats…",
    searchLabel: "Search chats",
    semantic: "Semantic search",
    clearSearch: "Clear search",
    semanticOff: "Semantic search isn't enabled — showing title matches.",
    similar: (count: number) => `${count} similar`,
    noSimilar: "No similar chats found.",
  },
  nav: {
    chat: { label: "Chats", title: "Chats" },
    library: { label: "Library", title: "Library" },
    documents: { label: "Documents", title: "Documents" },
    memory: { label: "Memory", title: "Memory" },
    boards: { label: "Boards", title: "Boards" },
    workflow: { label: "Workflow", title: "Workflow" },
    canvas: { label: "Canvas", title: "Canvas — edit a team's workflow graph" },
    users: { label: "Approvals", title: "Approvals — people waiting to be let in" },
    apps: { label: "Apps", title: "Apps — the apps loomcycle signs people in for" },
    access: { label: "My access", title: "My access — how you are connected and what your access rules allow" },
  },
  sidebar: {
    expand: "Expand sidebar",
    collapse: "Collapse sidebar",
    resizeMenu: "Resize the menu above the chat list",
    resizeMenuTitle: "Drag to give the chat list more room; double-click to show the whole menu",
    language: "Language",
    toLight: "Switch to light theme",
    toDark: "Switch to dark theme",
    toggleTheme: "Toggle color theme",
    logOut: "Log out",
    confirmLogOut: "Confirm log out",
    logOutQuestion: "Log out?",
    logOutSignIn: "This ends loomboard's sign-in on loomcycle — your loomcycle web session is not affected.",
    logOutToken: "This clears the saved connection — you'll need your loomcycle token to sign back in.",
  },
  access: {
    signedIn: "Signed in with loomcycle",
    connectedWithToken: "Connected with a token",
    signInOption: (gate: string) => `Sign-in option: ${gate}`,
    accessRules: (mode: string) => `Access rules: ${mode}`,
    groups: (groups: string) => `Groups: ${groups}`,
    kinds: { open: "open", admin: "admin", operator: "operator", isolated: "isolated", user: "user" },
  },
  signIn: {
    title: "Sign in to loomcycle",
    intro: "loomboard is a thin client over a loomcycle runtime. Enter its address, then sign in on loomcycle's own page.",
    baseUrl: "Base URL",
    baseUrlPlaceholder: "https://loomcycle.example.com — blank = local default",
    baseUrlHint: "Any reachable loomcycle (local, a LAN box like TrueNAS, or remote).",
    /** {url} is the address a blank Base URL means. */
    blankMeans: "Blank = {url}.",
    signIn: "Sign in with loomcycle",
    signInAt: (host: string) => `Sign in with loomcycle at ${host}`,
    signingIn: "Signing in…",
    finishInBrowser: "Finish signing in in your browser…",
    advanced: "Advanced",
    token: "Bearer token",
    tokenPlaceholder: "LOOMCYCLE_AUTH_TOKEN (blank if open mode)",
    tokenHint: "Stored in this browser only. Leave blank if the runtime has no auth.",
    tokenOnlyOperator: "On a server that requires sign-in, only an operator or service token works here.",
    connectWithToken: "Connect with token",
    /** {preset} {presets}: the preset and its setting, as code. */
    registerPreset: "Enable loomcycle's {preset} preset ({presets}).",
    /** As registerPreset, and {origin} {key}: this origin and the setting to add it to. */
    registerPresetOrigin: "Enable loomcycle's {preset} preset ({presets}) and add {origin} to {key}.",
    /** {app} {redirect} {origin}, as code. */
    registerClientDef: "Register this install as the app {app} (in loomboard: Apps): redirect URI {redirect} and allowed origin {origin}.",
    /** {key} {redirect} {origin}, as code. */
    registerConfig: "Register in {key}: redirect URI {redirect} and allowed origin {origin}.",
    cancelled: "Sign-in was cancelled before it finished.",
    inUse: "This tab is a copy of another signed-in loomboard tab. Sign in again to use loomboard here too.",
    kept: (reason: string) => `You are still signed in, but loomcycle did not answer — try again when it is back. (${reason})`,
    addressRequired: "Enter the loomcycle address as the Base URL to sign in.",
    addressMismatch: (expected: string, found: string) =>
      `This address's sign-in belongs to another server: ${expected} names ${found}. Nothing was sent there. Enter that server's address as the Base URL instead.`,
    pending: "Your account is awaiting approval. You can sign in once an administrator of this loomcycle has approved it.",
    denied: "loomcycle did not let this account sign in to loomboard. Ask its operator to check your account.",
    security:
      "The sign-in was refused for your safety: the response loomboard received does not belong to the sign-in it started. Start again — if this keeps happening, something may be interfering with the sign-in.",
    unregistered: (detail: string | undefined) =>
      "loomcycle does not accept loomboard from here: the app is not registered there, or not for this address." +
      (detail ? ` (${detail})` : "") +
      " Ask the operator to register it — see the addresses below.",
    expired: "The sign-in expired or was already used. Sign in again.",
    busy: "loomcycle is busy. Try again in a minute.",
    failed: (code: string) => `Sign-in failed (${code}).`,
    tokenRefused:
      "loomcycle refused this token. This server offers sign-in: use “Sign in with loomcycle” above. A server that requires sign-in accepts only an operator or service token here.",
    unsupported:
      "This loomcycle does not offer app sign-in: its operator has not set LOOMCYCLE_PUBLIC_URL. Ask them to, or connect with a token under Advanced.",
    useLoopback: (url: string) =>
      `Sign-in over plain http needs a loopback address loomcycle accepts: open loomboard at ${url} instead of localhost.`,
    noPending: "No sign-in was started in this tab, or it already finished. Sign in again.",
    signedOut: "Your loomcycle sign-in has ended — it was signed out, expired, or revoked. Sign in again.",
  },
  tiles: {
    states: {
      running: "running",
      needs_input: "needs input",
      done: "done",
      failed: "failed",
      cancelled: "cancelled",
      idle: "idle",
    },
    loading: "loading…",
    thinking: "thinking…",
    page: (title: string) => `page: ${title}`,
    untitledPage: "untitled",
    runFailed: "run failed",
    asking: "The agent is asking for input.",
  },
  docPanel: {
    label: "Linked document",
    document: "Document",
    close: "Close the document",
  },
  apps: {
    panel: "App panel",
    pinned: "Pinned apps",
    showPanel: "Show the app panel",
    showPanelCount: (count: number) => `Show the app panel (${count} pinned)`,
    hidePanel: "Hide the app panel",
    inChat: (title: string) => `in “${title}”`,
    bringBack: "Open its chat to ask the agent to bring it back.",
    openChat: "Open the chat",
    closesAt: (time: string) => `Closes at ${time} unless it is used.`,
    deadlinePassed: (time: string) => `Its idle deadline passed at ${time}; it may have closed.`,
  },
};

export type AppMessages = typeof en;
