import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  CaretLeftIcon,
  CaretRightIcon,
  ReceiptIcon,
} from "@phosphor-icons/react";
import {
  DataGrid,
  type GridColumn,
  SectionMessage,
} from "@/client/components/optic";
import {
  GhostRows,
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import {
  BudgetStatusBadge,
  USAGE_STATUS_LABELS,
  featureLabel,
  formatLimit,
  formatUsd,
  formatUtcDay,
} from "./apiSpendingFormat";
import {
  projectApiSpendingQueryOptions,
  projectApiUsageQueryOptions,
  type ApiUsageRow,
  type ProjectApiSpending as Summary,
} from "./apiSpendingQueries";
import { BudgetLimitsForm } from "./BudgetLimitsForm";

const ALLOWANCE_TITLE = "DataForSEO allowance";

/** The project settings "API spending" tab (self-hosted only). */
export function ProjectApiSpending({ projectId }: { projectId: string }) {
  const summaryQuery = useQuery(projectApiSpendingQueryOptions(projectId));
  const summary = summaryQuery.data;

  if (summaryQuery.isPending) {
    return (
      <Section title={ALLOWANCE_TITLE}>
        <GhostRows rows={5} label="Loading API spending" />
      </Section>
    );
  }
  if (!summary) {
    return (
      <Section title={ALLOWANCE_TITLE}>
        <LoadError
          error={summaryQuery.error}
          fallback="We couldn't load this project's API spending."
          onRetry={() => void summaryQuery.refetch()}
          retrying={summaryQuery.isFetching}
        />
      </Section>
    );
  }
  return (
    <>
      {summaryQuery.isError ? (
        <LoadError
          error={summaryQuery.error}
          fallback="We couldn't refresh this project's API spending."
          onRetry={() => void summaryQuery.refetch()}
          retrying={summaryQuery.isFetching}
        />
      ) : null}
      <AllowanceSection summary={summary} />
      {/* key resets the form's baseline when switching projects */}
      <BudgetLimitsForm
        key={projectId}
        projectId={projectId}
        summary={summary}
      />
      <FeatureBreakdown rows={summary.featureBreakdown} />
      <RecentUsage projectId={projectId} />
    </>
  );
}

function statusNote(summary: Summary) {
  if (summary.paused) {
    return "Paid DataForSEO usage is paused. Calls already sent still finish, and saved results stay available.";
  }
  if (!summary.configured) {
    return "No limits set yet, so paid usage is unlimited.";
  }
  if (summary.monthlyLimitUsd === null && summary.totalLimitUsd === null) {
    return "Paid usage is unlimited.";
  }
  return "Limits count recorded costs plus calls still in progress.";
}

function availableLabel(summary: Summary) {
  if (summary.paused) return "None while paused";
  if (summary.availableUsd === null) return "Unlimited";
  return formatUsd(summary.availableUsd);
}

function AllowanceSection({ summary }: { summary: Summary }) {
  const amounts = [
    {
      label: "This month",
      value: formatUsd(summary.monthRecordedUsd),
      hint: `of ${formatLimit(summary.monthlyLimitUsd, summary.configured)} monthly limit`,
    },
    {
      label: "Total",
      value: formatUsd(summary.totalRecordedUsd),
      hint: `of ${formatLimit(summary.totalLimitUsd, summary.configured)} total limit`,
    },
    {
      label: "In progress",
      value: formatUsd(summary.inFlightUsd),
      hint: "Reserved for calls still running",
    },
    {
      label: "Estimated",
      value: formatUsd(summary.estimatedUsd),
      hint: "Calls whose cost was never confirmed, counted at their estimate",
    },
    {
      label: "Available for new work",
      value: availableLabel(summary),
      hint: "Room left under the tighter limit",
    },
  ];
  return (
    <Section
      title={ALLOWANCE_TITLE}
      description={statusNote(summary)}
      actions={<BudgetStatusBadge status={summary.status} />}
      footer={
        <p className="o-ws-muted">
          {summary.trackingStartedAt
            ? `Tracking since ${formatUtcDay(summary.trackingStartedAt)}.`
            : "No paid usage recorded yet."}{" "}
          This month started {formatUtcDay(summary.monthStart)} 00:00 UTC. Month
          resets {formatUtcDay(summary.nextMonthStart)} 00:00 UTC.
        </p>
      }
    >
      {amounts.map((amount) => (
        <Row key={amount.label} label={amount.label} description={amount.hint}>
          <span className="o-ws-strong">{amount.value}</span>
        </Row>
      ))}
    </Section>
  );
}

type FeatureRow = Summary["featureBreakdown"][number];

const FEATURE_COLUMNS: GridColumn<FeatureRow>[] = [
  {
    id: "feature",
    header: "Feature",
    width: "minmax(160px, 1fr)",
    cell: (row) => featureLabel(row.feature),
  },
  {
    id: "recorded",
    header: "Recorded",
    width: "120px",
    align: "end",
    cell: (row) => formatUsd(row.recordedUsd),
  },
  {
    id: "estimated",
    header: "Estimated",
    width: "120px",
    align: "end",
    cell: (row) => formatUsd(row.estimatedUsd),
  },
];

function FeatureBreakdown({ rows }: { rows: FeatureRow[] }) {
  return (
    <Section
      title="By feature"
      description="All usage since tracking started"
      flush
    >
      {rows.length === 0 ? (
        <SectionMessage compact icon={ReceiptIcon} title="No paid usage yet">
          Costs appear here once this project makes a paid DataForSEO call.
        </SectionMessage>
      ) : (
        <DataGrid
          label="Spending by feature"
          columns={FEATURE_COLUMNS}
          rows={rows}
          getRowId={(row) => row.feature ?? "unattributed"}
        />
      )}
    </Section>
  );
}

function usageCost(row: ApiUsageRow) {
  if (row.status === "completed") return formatUsd(row.costUsd ?? 0);
  if (row.status === "released") return "—";
  return `~${formatUsd(row.estimatedCostUsd)} estimate`;
}

const USAGE_COLUMNS: GridColumn<ApiUsageRow>[] = [
  {
    id: "time",
    header: "Time",
    width: "minmax(150px, 0.8fr)",
    cell: (row) => (
      <span className="o-ws-muted">
        {new Date(row.startedAt).toLocaleString()}
      </span>
    ),
  },
  {
    id: "operation",
    header: "Operation",
    width: "minmax(160px, 1fr)",
    cell: (row) => <span className="o-ws-mono">{row.operation}</span>,
  },
  {
    id: "feature",
    header: "Feature",
    width: "minmax(120px, 0.8fr)",
    hideBelow: 640,
    cell: (row) => featureLabel(row.feature),
  },
  {
    id: "cost",
    header: "Cost",
    width: "150px",
    align: "end",
    cell: (row) => usageCost(row),
  },
  {
    id: "status",
    header: "Status",
    width: "110px",
    cell: (row) => USAGE_STATUS_LABELS[row.status],
  },
];

function RecentUsage({ projectId }: { projectId: string }) {
  const [page, setPage] = useState(1);
  const usageQuery = useQuery(projectApiUsageQueryOptions(projectId, page));
  const usage = usageQuery.data;

  return (
    <Section title="Recent usage" description="Newest first" flush>
      {usageQuery.isPending ? (
        <GhostRows rows={3} label="Loading recent usage" />
      ) : !usage ? (
        <LoadError
          error={usageQuery.error}
          fallback="We couldn't load recent usage."
          onRetry={() => void usageQuery.refetch()}
          retrying={usageQuery.isFetching}
        />
      ) : usage.rows.length === 0 && page === 1 ? (
        <SectionMessage compact icon={ReceiptIcon} title="No paid calls yet">
          Each paid DataForSEO call this project makes is listed here.
        </SectionMessage>
      ) : (
        <>
          <DataGrid
            label="Recent usage"
            columns={USAGE_COLUMNS}
            rows={usage.rows}
            getRowId={(row) => row.id}
          />
          <PageSteps
            page={page}
            hasNextPage={usage.hasNextPage}
            loading={usageQuery.isPlaceholderData}
            onPage={setPage}
          />
        </>
      )}
    </Section>
  );
}

/**
 * Previous and next, without a page count: the usage list only knows whether
 * another page follows (the optic Pager needs the total).
 */
function PageSteps({
  page,
  hasNextPage,
  loading,
  onPage,
}: {
  page: number;
  hasNextPage: boolean;
  loading: boolean;
  onPage: (page: number) => void;
}) {
  if (page === 1 && !hasNextPage) return null;
  return (
    <div className="o-pager">
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Previous page"
        disabled={page <= 1 || loading}
        onClick={() => onPage(page - 1)}
      >
        <CaretLeftIcon aria-hidden />
      </button>
      <span className="o-pg">Page {page}</span>
      <button
        type="button"
        className="o-btn o-btn-quiet o-sm o-icon-btn"
        aria-label="Next page"
        disabled={!hasNextPage || loading}
        onClick={() => onPage(page + 1)}
      >
        <CaretRightIcon aria-hidden />
      </button>
    </div>
  );
}
