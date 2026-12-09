import { useQuery } from "@tanstack/react-query";
import { WarningIcon } from "@phosphor-icons/react";
import {
  formatCount,
  formatCtr,
} from "@/client/features/search-performance/SearchPerformanceColumns";
import { getUmamiDashboardReport } from "@/serverFunctions/umami";
import {
  DashPanel,
  Delta,
  Ghost,
  MetaParts,
  PanelError,
  PanelLink,
  Stat,
} from "./parts";

const NOT_CONNECTED_COPY = {
  umami_not_configured: "Umami isn’t set up on this deployment.",
  umami_not_connected: "No Umami website is connected to this project.",
  umami_website_not_found:
    "The connected website is no longer available to the Umami API key.",
  umami_unauthorized: "Umami rejected the API key.",
} as const;

function statValue(value: number | null, format: (value: number) => string) {
  return value === null ? "–" : format(value);
}

function formatDuration(seconds: number): string {
  const rounded = Math.round(seconds);
  const minutes = Math.floor(rounded / 60);
  return minutes > 0 ? `${minutes}m ${rounded % 60}s` : `${rounded}s`;
}

function formatShortDate(date: string): string {
  // Construct in local time: Date.parse("2026-08-01") is UTC midnight.
  const [year, month, day] = date.split("-").map(Number);
  return new Date(year, month - 1, day).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** The report's change is a fraction (0.12); Delta shows whole percents. */
function percent(change: number | null) {
  return change === null ? null : Math.round(change * 100);
}

/** Site traffic from the project's Umami website, previous period compared. */
export function UmamiCard({
  projectId,
  websiteId,
}: {
  projectId: string;
  websiteId: string | null;
}) {
  const reportQuery = useQuery({
    queryKey: ["dashboardUmamiReport", projectId, websiteId],
    queryFn: () => getUmamiDashboardReport({ data: { projectId } }),
  });
  const result = reportQuery.data;
  const report = result?.connected ? result.report : null;
  const range = report?.request.resolvedDateRange;

  return (
    <DashPanel
      id="umami"
      title="Umami analytics"
      meta={
        report && range ? (
          <MetaParts
            parts={[
              report.source.websiteName,
              `${formatShortDate(range.startDate)} – ${formatShortDate(range.endDate)}`,
              report.request.timeZone,
            ]}
          />
        ) : null
      }
      action={
        <PanelLink
          to="/p/$projectId/settings/integrations"
          params={{ projectId }}
          hash="umami"
        >
          {result && !result.connected ? "Open Integrations" : "Manage"}
        </PanelLink>
      }
    >
      {reportQuery.isError ? (
        <PanelError
          title="Couldn't load Umami data"
          error={reportQuery.error}
          icon={WarningIcon}
          retrying={reportQuery.isFetching}
          onRetry={() => void reportQuery.refetch()}
        />
      ) : !result ? (
        <div className="o-dash-body" aria-hidden>
          <div className="o-dash-stats">
            {[56, 48, 52, 40].map((width, index) => (
              <div key={index} className="o-stat">
                <Ghost width={72} height={6} />
                <Ghost width={width} height={14} className="o-dash-ghost-v" />
              </div>
            ))}
          </div>
        </div>
      ) : !result.connected ? (
        <div className="o-dash-body">
          <div className="o-dash-chart-empty o-dash-fill">
            {NOT_CONNECTED_COPY[result.reason]} Check the Umami settings in
            Integrations.
          </div>
        </div>
      ) : (
        <UmamiStats report={result.report} />
      )}
    </DashPanel>
  );
}

type UmamiReport = Extract<
  Awaited<ReturnType<typeof getUmamiDashboardReport>>,
  { connected: true }
>["report"];

function UmamiStats({ report }: { report: UmamiReport }) {
  const { current, comparison, channels } = report;
  if (current.pageviews === 0 && current.visits === 0) {
    return (
      <div className="o-dash-body">
        <div className="o-dash-chart-empty o-dash-fill">
          No traffic recorded in this period yet.
        </div>
      </div>
    );
  }
  const organicVisits =
    channels.find((row) => row.channel === "organicSearch")?.visits ?? 0;
  const searchShare =
    current.visits > 0 ? organicVisits / current.visits : null;
  const vs = "vs the previous period";

  return (
    <div className="o-dash-body">
      <dl className="o-dash-stats">
        <Stat label="Visitors" value={statValue(current.visitors, formatCount)}>
          <Delta
            change={percent(comparison.visitors.percentChange)}
            label={vs}
          />
        </Stat>
        <Stat label="Visits" value={statValue(current.visits, formatCount)}>
          <Delta change={percent(comparison.visits.percentChange)} label={vs} />
        </Stat>
        <Stat
          label="Pageviews"
          value={statValue(current.pageviews, formatCount)}
        >
          <Delta
            change={percent(comparison.pageviews.percentChange)}
            label={vs}
          />
        </Stat>
        <Stat
          label="Bounce rate"
          value={statValue(current.bounceRate, formatCtr)}
        >
          <Delta
            change={percent(comparison.bounceRate.percentChange)}
            lowerIsBetter
            label={vs}
          />
        </Stat>
        <Stat
          label="Avg. visit duration"
          value={statValue(current.avgVisitSeconds, formatDuration)}
        >
          <Delta
            change={percent(comparison.avgVisitSeconds.percentChange)}
            label={vs}
          />
        </Stat>
        <Stat
          label="Search engine share"
          value={statValue(searchShare, formatCtr)}
        />
      </dl>
    </div>
  );
}
