import { useMutation, useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { DownloadSimpleIcon, FolderDashedIcon } from "@phosphor-icons/react";
import { useId, useState } from "react";
import {
  Btn,
  DataGrid,
  type GridColumn,
  SectionMessage,
  Switch,
} from "@/client/components/optic";
import {
  GhostRows,
  LoadError,
  Row,
  Section,
} from "@/client/features/settings/optic/layout";
import { useCanManageBilling } from "@/client/features/team/organizationQueries";
import type { CsvValue } from "@/client/lib/csv";
import { exportRows } from "@/client/lib/exportRows";
import { exportOrganizationDataforseoUsage } from "@/serverFunctions/projectDataforseoBudgets";
import {
  BudgetStatusBadge,
  USAGE_STATUS_LABELS,
  featureLabel,
  formatLimit,
  formatUsd,
  roundUsd,
} from "./apiSpendingFormat";
import {
  organizationApiSpendingQueryOptions,
  type OrganizationApiSpendingRow,
} from "./apiSpendingQueries";

/** The organization's DataForSEO spending across every project (self-hosted only). */
export function OrganizationApiSpending() {
  return (
    <>
      <ProjectSpendingTable />
      <UsageExport />
    </>
  );
}

const SPENDING_COLUMNS: GridColumn<OrganizationApiSpendingRow>[] = [
  {
    id: "project",
    header: "Project",
    width: "minmax(160px, 1.4fr)",
    cell: (row) =>
      row.archived ? (
        // Archived projects cannot be opened until restored from Projects.
        <span className="o-tag">
          <span className="o-ws-strong">{row.name}</span>
          <span className="o-ws-tag">Archived</span>
        </span>
      ) : (
        <Link
          to="/p/$projectId/settings/api-spending"
          params={{ projectId: row.projectId }}
          className="o-link"
        >
          {row.name}
        </Link>
      ),
  },
  {
    id: "month",
    header: "This month",
    width: "100px",
    align: "end",
    cell: (row) => formatUsd(row.monthRecordedUsd),
  },
  {
    id: "monthlyLimit",
    header: "Monthly limit",
    width: "110px",
    align: "end",
    hideBelow: 900,
    cell: (row) => formatLimit(row.monthlyLimitUsd, row.configured),
  },
  {
    id: "total",
    header: "Total",
    width: "100px",
    align: "end",
    cell: (row) => formatUsd(row.totalRecordedUsd),
  },
  {
    id: "totalLimit",
    header: "Total limit",
    width: "110px",
    align: "end",
    hideBelow: 900,
    cell: (row) => formatLimit(row.totalLimitUsd, row.configured),
  },
  {
    id: "inProgress",
    header: "In progress",
    width: "130px",
    align: "end",
    hideBelow: 720,
    cell: (row) => (
      <span>
        {formatUsd(row.inFlightUsd)}
        {roundUsd(row.estimatedUsd) > 0 ? (
          <span className="o-ws-muted">
            {" "}
            + {formatUsd(row.estimatedUsd)} estimated
          </span>
        ) : null}
      </span>
    ),
  },
  {
    id: "status",
    header: "Status",
    width: "150px",
    cell: (row) => <BudgetStatusBadge status={row.status} />,
  },
];

function ProjectSpendingTable() {
  const spendingQuery = useQuery(organizationApiSpendingQueryOptions());
  const [showArchived, setShowArchived] = useState(true);
  const switchId = useId();
  const rows = spendingQuery.data;
  const visible = showArchived ? rows : rows?.filter((row) => !row.archived);

  return (
    <Section
      title="Spending by project"
      description="This month is the current UTC calendar month. In progress counts calls still running."
      actions={
        <label htmlFor={switchId} className="o-tag">
          <Switch
            id={switchId}
            checked={showArchived}
            onCheckedChange={setShowArchived}
          />
          Show archived
        </label>
      }
      flush
    >
      {spendingQuery.isPending ? (
        <GhostRows rows={3} label="Loading API spending" />
      ) : !visible ? (
        <LoadError
          error={spendingQuery.error}
          fallback="We couldn't load API spending."
          onRetry={() => void spendingQuery.refetch()}
          retrying={spendingQuery.isFetching}
        />
      ) : visible.length === 0 ? (
        <SectionMessage
          compact
          icon={FolderDashedIcon}
          title="No active projects"
        >
          Turn on Show archived to see archived projects&rsquo; spending.
        </SectionMessage>
      ) : (
        <DataGrid
          label="Spending by project"
          columns={SPENDING_COLUMNS}
          rows={visible}
          getRowId={(row) => row.projectId}
        />
      )}
    </Section>
  );
}

type ExportRow = Awaited<
  ReturnType<typeof exportOrganizationDataforseoUsage>
>[number];

const EXPORT_HEADERS = [
  "Started at (UTC)",
  "Completed at (UTC)",
  "Project",
  "Project ID",
  "Feature",
  "Operation",
  "Status",
  "Recorded cost (USD)",
  "Estimated cost (USD)",
  "Run ID",
  "Actor user ID",
  "Usage ID",
];

/**
 * Full precision, as text: the CSV builder rounds numbers to cents, which
 * would turn a $0.0006 call into $0.00.
 */
const exportAmount = (value: number) =>
  roundUsd(value)
    .toFixed(8)
    .replace(/\.?0+$/, "");

/**
 * Recorded and estimated amounts get their own columns, so a sum of either is
 * meaningful. Released calls cost nothing and leave both empty. Opening
 * balances are recorded rows with operation "opening_balance".
 */
function toExportRow(row: ExportRow): CsvValue[] {
  const unsettled = row.status === "pending" || row.status === "estimated";
  return [
    row.startedAt,
    row.completedAt,
    row.projectName,
    row.projectId,
    featureLabel(row.feature),
    row.operation,
    USAGE_STATUS_LABELS[row.status],
    row.status === "completed" ? exportAmount(row.costUsd ?? 0) : null,
    unsettled ? exportAmount(row.estimatedCostUsd) : null,
    row.runId,
    row.actorUserId,
    row.id,
  ];
}

/** YYYY-MM-DD of the current UTC day. */
const utcToday = () => new Date().toISOString().slice(0, 10);

function UsageExport() {
  const canManage = useCanManageBilling();
  const [from, setFrom] = useState(() => `${utcToday().slice(0, 8)}01`);
  const [to, setTo] = useState(utcToday);
  const fromId = useId();
  const toId = useId();
  const rangeValid = from !== "" && to !== "" && from <= to;

  const exportMutation = useMutation({
    mutationFn: (range: { from: string; to: string }) =>
      exportOrganizationDataforseoUsage({ data: range }),
    onSuccess: (rows, range) =>
      exportRows({
        format: "csv",
        feature: "api_spending",
        headers: EXPORT_HEADERS,
        rows: rows.map(toExportRow),
        filename: `dataforseo-usage-${range.from}-to-${range.to}`,
      }),
  });

  return (
    <Section
      title="Export usage"
      description="Every paid call in the date range (UTC days), for reviewing project costs against client agreements."
      footer={
        canManage ? (
          <Btn
            icon={<DownloadSimpleIcon aria-hidden />}
            disabled={!rangeValid}
            pending={exportMutation.isPending}
            onClick={() => exportMutation.mutate({ from, to })}
          >
            Export CSV
          </Btn>
        ) : (
          <p className="o-ws-muted">
            Only an organization owner can export usage.
          </p>
        )
      }
    >
      {canManage ? (
        <>
          <Row field label="From" htmlFor={fromId}>
            <input
              id={fromId}
              type="date"
              className="o-input"
              value={from}
              max={to || undefined}
              onChange={(event) => setFrom(event.target.value)}
            />
          </Row>
          <Row
            field
            label="To"
            htmlFor={toId}
            error={
              rangeValid
                ? undefined
                : "Pick a start date on or before the end date."
            }
          >
            <input
              id={toId}
              type="date"
              className="o-input"
              value={to}
              min={from || undefined}
              onChange={(event) => setTo(event.target.value)}
            />
          </Row>
        </>
      ) : null}
    </Section>
  );
}
