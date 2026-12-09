import { Link } from "@tanstack/react-router";
import { NavSeg, navLinkActive } from "@/client/features/settings/optic/layout";
import { isHostedClientAuthMode } from "@/lib/auth-mode";

export function SettingsTabs({ projectId }: { projectId: string }) {
  return (
    <NavSeg label="Project settings sections">
      <Link
        to="/p/$projectId/settings"
        params={{ projectId }}
        activeOptions={{ exact: true }}
        activeProps={navLinkActive}
      >
        General
      </Link>
      <Link
        to="/p/$projectId/settings/integrations"
        params={{ projectId }}
        activeProps={navLinkActive}
      >
        Integrations
      </Link>
      {/* Hosted deployments bill through credits; the per-project DataForSEO
          ledger only exists on self-hosted ones. */}
      {isHostedClientAuthMode() ? null : (
        <Link
          to="/p/$projectId/settings/api-spending"
          params={{ projectId }}
          activeProps={navLinkActive}
        >
          API spending
        </Link>
      )}
    </NavSeg>
  );
}
