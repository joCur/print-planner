import type { QueryClient } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from "@tanstack/react-router";
import { AddProjectPage } from "./add-project-page.tsx";
import { AppShell } from "./app-shell.tsx";
import { passwordResetQuery, registrationQuery, sessionQuery } from "./auth-client.ts";
import { AuthPage } from "./auth-page.tsx";
import { CollectionPage } from "./collection-page.tsx";
import { collectionsQuery } from "./collections-client.ts";
import { EditProjectPage } from "./edit-project-page.tsx";
import { applyLanguage } from "./i18n.ts";
import { IdeasPage } from "./ideas-page.tsx";
import { PageLoading } from "./page-loading.tsx";
import { ForgotPasswordPage, ResetPasswordPage } from "./password-reset-pages.tsx";
import { PrintedPage } from "./printed-page.tsx";
import { ProjectNotFound, ProjectPage } from "./project-page.tsx";
import {
  ideasQuery,
  printedQuery,
  projectQuery,
  queueQuery,
  uploadLimitQuery,
} from "./projects-client.ts";
import { QueuePage } from "./queue-page.tsx";
import { settingsQuery } from "./settings-client.ts";
import { SettingsPage } from "./settings-page.tsx";

interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Outlet });

interface AuthSearch {
  // The text of an import link opened while signed out; the import continues after signing in.
  importUrl?: string;
}

function validateAuthSearch(search: Record<string, unknown>): AuthSearch {
  return typeof search.importUrl === "string" ? { importUrl: search.importUrl } : {};
}

async function redirectSignedInUsers({
  context,
  search,
}: {
  context: RouterContext;
  search: AuthSearch;
}) {
  const session = await context.queryClient.ensureQueryData(sessionQuery);
  if (session) {
    throw search.importUrl === undefined
      ? redirect({ to: "/queue" })
      : redirect({ to: "/import", search: { url: search.importUrl } });
  }
}

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  validateSearch: validateAuthSearch,
  beforeLoad: redirectSignedInUsers,
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(registrationQuery),
      context.queryClient.ensureQueryData(passwordResetQuery),
    ]),
  component: function SignInRoute() {
    return <AuthPage mode="sign-in" importUrl={signInRoute.useSearch().importUrl} />;
  },
});

const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-up",
  validateSearch: validateAuthSearch,
  beforeLoad: async ({ context, search }) => {
    await redirectSignedInUsers({ context, search });
    const registration = await context.queryClient.ensureQueryData(registrationQuery);
    if (!registration.enabled) {
      throw redirect({ to: "/sign-in", search });
    }
  },
  loader: ({ context }) => context.queryClient.ensureQueryData(passwordResetQuery),
  component: function SignUpRoute() {
    return <AuthPage mode="sign-up" importUrl={signUpRoute.useSearch().importUrl} />;
  },
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  beforeLoad: async ({ context }) => {
    await redirectSignedInUsers({ context, search: {} });
    const passwordReset = await context.queryClient.ensureQueryData(passwordResetQuery);
    if (!passwordReset.enabled) {
      throw redirect({ to: "/sign-in" });
    }
  },
  component: ForgotPasswordPage,
});

interface ResetPasswordSearch {
  token?: string;
}

// Opened from the emailed link, so neither a session nor the mail setting sends anyone away;
// an unknown or used token shows as an invalid link.
const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  validateSearch: (search: Record<string, unknown>): ResetPasswordSearch =>
    typeof search.token === "string" ? { token: search.token } : {},
  component: function ResetPasswordRoute() {
    return <ResetPasswordPage token={resetPasswordRoute.useSearch().token} />;
  },
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ context, location }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery);
    if (!session) {
      const { search } = location;
      const importUrl =
        location.pathname === "/import" && "url" in search && typeof search.url === "string"
          ? search.url
          : undefined;
      throw redirect({ to: "/sign-in", search: importUrl === undefined ? {} : { importUrl } });
    }
    const settings = await context.queryClient.ensureQueryData(settingsQuery);
    await applyLanguage(settings.language);
    return { session };
  },
  component: AppShell,
});

const indexRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/",
  beforeLoad: () => {
    throw redirect({ to: "/queue" });
  },
});

const ideasRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/ideas",
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(ideasQuery),
      context.queryClient.ensureQueryData(collectionsQuery),
    ]),
  component: IdeasPage,
});

// A collection that is not there, deleted or someone else's, shows as not found on its own page.
const collectionRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/ideas/collections/$collectionId",
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(ideasQuery),
      context.queryClient.ensureQueryData(collectionsQuery),
    ]),
  component: CollectionPage,
});

const queueRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/queue",
  // The overview tiles show the last week's printed time, so Printed loads alongside.
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(queueQuery),
      context.queryClient.ensureQueryData(printedQuery),
    ]),
  component: QueuePage,
});

const printedRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/printed",
  loader: ({ context }) => context.queryClient.ensureQueryData(printedQuery),
  component: PrintedPage,
});

interface AddProjectSearch {
  // Set when adding was opened from a collection's page; what is added goes into that collection.
  collection?: string;
}

const addProjectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/add",
  validateSearch: (search: Record<string, unknown>): AddProjectSearch =>
    typeof search.collection === "string" ? { collection: search.collection } : {},
  // The manual form checks a chosen image against the upload limit.
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(uploadLimitQuery),
      context.queryClient.ensureQueryData(collectionsQuery),
    ]),
  component: function AddProjectRoute() {
    const { collection } = addProjectRoute.useSearch();
    return <AddProjectPage collectionId={collection} />;
  },
});

interface ImportSearch {
  url?: string;
}

const importRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/import",
  validateSearch: (search: Record<string, unknown>): ImportSearch =>
    typeof search.url === "string" ? { url: search.url } : {},
  loader: ({ context }) =>
    Promise.all([
      context.queryClient.ensureQueryData(uploadLimitQuery),
      context.queryClient.ensureQueryData(collectionsQuery),
    ]),
  component: function ImportRoute() {
    const { url } = importRoute.useSearch();
    return <AddProjectPage key={url} sharedText={url ?? ""} />;
  },
});

// A project that is not there, deleted or someone else's, shows as not found on its own page.
const projectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId",
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(projectQuery(params.projectId)),
  component: ProjectPage,
  notFoundComponent: ProjectNotFound,
});

interface EditProjectSearch {
  // Set when editing was opened from the project's page, which saving and cancelling return to.
  from?: "project";
}

const editProjectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/edit",
  validateSearch: (search: Record<string, unknown>): EditProjectSearch =>
    search.from === "project" ? { from: "project" } : {},
  loader: ({ context, params }) =>
    Promise.all([
      context.queryClient.ensureQueryData(projectQuery(params.projectId)),
      context.queryClient.ensureQueryData(uploadLimitQuery),
    ]),
  component: EditProjectPage,
});

const settingsRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/settings",
  component: SettingsPage,
});

const routeTree = rootRoute.addChildren([
  signInRoute,
  signUpRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  appRoute.addChildren([
    indexRoute,
    ideasRoute,
    collectionRoute,
    queueRoute,
    printedRoute,
    addProjectRoute,
    importRoute,
    projectRoute,
    editProjectRoute,
    settingsRoute,
  ]),
]);

// Quick loads show nothing; only a load that takes longer than this shows the print loop.
const pendingAfterMs = 300;

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({
    routeTree,
    context: { queryClient },
    defaultPendingComponent: PageLoading,
    defaultPendingMs: pendingAfterMs,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
  interface HistoryState {
    // Set after saving projects so Ideas can point out their cards.
    savedProjectIds?: string[];
  }
}
