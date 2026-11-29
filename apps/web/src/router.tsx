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
import { registrationQuery, sessionQuery } from "./auth-client.ts";
import { AuthPage } from "./auth-page.tsx";
import { EditProjectPage } from "./edit-project-page.tsx";
import { applyLanguage } from "./i18n.ts";
import { IdeasPage } from "./ideas-page.tsx";
import { PrintedPage } from "./printed-page.tsx";
import { ideasQuery, printedQuery, projectQuery, queueQuery } from "./projects-client.ts";
import { QueuePage } from "./queue-page.tsx";
import { settingsQuery } from "./settings-client.ts";
import { SettingsPage } from "./settings-page.tsx";

interface RouterContext {
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({ component: Outlet });

async function redirectSignedInUsers({ context }: { context: RouterContext }) {
  const session = await context.queryClient.ensureQueryData(sessionQuery);
  if (session) {
    throw redirect({ to: "/queue" });
  }
}

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  beforeLoad: redirectSignedInUsers,
  loader: ({ context }) => context.queryClient.ensureQueryData(registrationQuery),
  component: () => <AuthPage mode="sign-in" />,
});

const signUpRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-up",
  beforeLoad: async ({ context }) => {
    await redirectSignedInUsers({ context });
    const registration = await context.queryClient.ensureQueryData(registrationQuery);
    if (!registration.enabled) {
      throw redirect({ to: "/sign-in" });
    }
  },
  component: () => <AuthPage mode="sign-up" />,
});

const appRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "app",
  beforeLoad: async ({ context }) => {
    const session = await context.queryClient.ensureQueryData(sessionQuery);
    if (!session) {
      throw redirect({ to: "/sign-in" });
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
  loader: ({ context }) => context.queryClient.ensureQueryData(ideasQuery),
  component: IdeasPage,
});

const queueRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/queue",
  loader: ({ context }) => context.queryClient.ensureQueryData(queueQuery),
  component: QueuePage,
});

const printedRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/printed",
  loader: ({ context }) => context.queryClient.ensureQueryData(printedQuery),
  component: PrintedPage,
});

const addProjectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/add",
  component: AddProjectPage,
});

const editProjectRoute = createRoute({
  getParentRoute: () => appRoute,
  path: "/projects/$projectId/edit",
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(projectQuery(params.projectId)),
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
  appRoute.addChildren([
    indexRoute,
    ideasRoute,
    queueRoute,
    printedRoute,
    addProjectRoute,
    editProjectRoute,
    settingsRoute,
  ]),
]);

export function createAppRouter(queryClient: QueryClient) {
  return createRouter({ routeTree, context: { queryClient } });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
  interface HistoryState {
    // Set after saving a project so Ideas can point out its card.
    savedProjectId?: string;
  }
}
