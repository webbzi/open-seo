import { queryClient } from "@/client/tanstack-db/queryClient";
import { googleConnectionOptions } from "@/client/features/integrations/googleProviders";
import { createFileRoute } from "@tanstack/react-router";
import { GoogleConnectionCard } from "@/client/features/integrations/GoogleConnectionCard";
import {
  UmamiConnectionCard,
  umamiConnectionOptions,
} from "@/client/features/integrations/UmamiConnectionCard";
import { CrawlerAccessSettings } from "@/client/features/settings/CrawlerAccessSettings";
import { EmbedSettings } from "@/client/features/embeds/EmbedSettings";
import { IndexNowSettings } from "@/client/features/settings/IndexNowSettings";

export const Route = createFileRoute(
  "/_app/p/$projectId/settings/integrations",
)({
  loader: ({ params }) => {
    // Start the connection checks on link intent without holding up navigation.
    void queryClient.prefetchQuery(
      googleConnectionOptions("gsc", params.projectId),
    );
    void queryClient.prefetchQuery(
      googleConnectionOptions("ga4", params.projectId),
    );
    void queryClient.prefetchQuery(umamiConnectionOptions(params.projectId));
  },
  remountDeps: ({ params }) => params.projectId,
  component: ProjectIntegrationsRoute,
});

function ProjectIntegrationsRoute() {
  const { projectId } = Route.useParams();

  return (
    <>
      {/* The ids are the targets old #search-console / #google-analytics deep
          links are redirected to from the settings index. Each card's title
          names its integration, so the sections carry no heading. */}
      <div className="o-ws-pair">
        <section id="search-console" className="o-ws-anchor">
          <GoogleConnectionCard provider="gsc" projectId={projectId} />
        </section>
        <section id="google-analytics" className="o-ws-anchor">
          <GoogleConnectionCard provider="ga4" projectId={projectId} />
        </section>
      </div>

      <section id="umami" className="o-ws-anchor">
        <UmamiConnectionCard projectId={projectId} />
      </section>

      <EmbedSettings projectId={projectId} />

      <IndexNowSettings projectId={projectId} />

      <CrawlerAccessSettings projectId={projectId} />
    </>
  );
}
