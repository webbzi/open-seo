import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { isHostedClientAuthMode, usesBetterAuthClient } from "@/lib/auth-mode";
import { pageHead } from "@/client/lib/pageHead";
import {
  NavSeg,
  navLinkActive,
  WorkspacePage,
} from "@/client/features/settings/optic/layout";

export const Route = createFileRoute("/_app/settings")({
  head: () => pageHead("Settings"),
  component: SettingsLayout,
});

// Account-level settings, tabbed like project settings. Personal = the
// signed-in user (theme, API keys, analytics); Organization = the active org
// (team); API spending = DataForSEO spend across the org's projects.
// Billing keeps its own page — it's linked from paywalls all over.
function SettingsLayout() {
  // Access / no-auth self-host has no memberships — the organization tab
  // would 404. Hosted bills through credits, so it has no per-project API
  // spending.
  const hasOrganization = usesBetterAuthClient();
  const hasApiSpending = !isHostedClientAuthMode();

  return (
    <WorkspacePage
      title="Settings"
      nav={
        hasOrganization || hasApiSpending ? (
          <NavSeg label="Settings sections">
            <Link
              to="/settings"
              activeOptions={{ exact: true }}
              activeProps={navLinkActive}
            >
              Personal
            </Link>
            {hasOrganization ? (
              <Link to="/settings/organization" activeProps={navLinkActive}>
                Organization
              </Link>
            ) : null}
            {hasApiSpending ? (
              <Link to="/settings/api-spending" activeProps={navLinkActive}>
                API spending
              </Link>
            ) : null}
          </NavSeg>
        ) : null
      }
    >
      <Outlet />
    </WorkspacePage>
  );
}
