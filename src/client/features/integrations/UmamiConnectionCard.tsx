import * as React from "react";
import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ArrowClockwiseIcon, ChartBarIcon } from "@phosphor-icons/react";
import { toast } from "sonner";
import { Btn, ConfirmAction, Panel } from "@/client/components/optic";
import { SafeExternalLink } from "@/client/components/SafeExternalLink";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/client/components/ui/select";
import { getStandardErrorMessage } from "@/client/lib/error-messages";
import {
  disconnectUmami,
  getUmamiConnection,
  listUmamiWebsites,
  setUmamiWebsite,
} from "@/serverFunctions/umami";

const UMAMI_SETUP_DOCS_URL =
  "https://github.com/every-app/open-seo/blob/main/docs/SELF_HOSTING_UMAMI.md";

type UmamiConnection = Awaited<ReturnType<typeof getUmamiConnection>>;
type UmamiWebsite = Awaited<
  ReturnType<typeof listUmamiWebsites>
>["websites"][number];

export const umamiConnectionOptions = (projectId: string) =>
  queryOptions({
    queryKey: ["umamiConnection", projectId],
    queryFn: () => getUmamiConnection({ data: { projectId } }),
  });

function websiteLabel(website: { name: string; domain: string | null }) {
  return website.domain ? `${website.name} · ${website.domain}` : website.name;
}

/** Maps one project to a website on the deployment's Umami instance. */
export function UmamiConnectionCard({ projectId }: { projectId: string }) {
  const queryClient = useQueryClient();
  const connectionOptions = umamiConnectionOptions(projectId);
  const connectionQuery = useQuery(connectionOptions);
  const connection = connectionQuery.data;
  const [picking, setPicking] = React.useState(false);
  const [confirmingDisconnect, setConfirmingDisconnect] = React.useState(false);

  const configured = connection?.configured === true;
  const connected = configured && connection.connected;
  const canManage = connection?.canManage === true;
  const showPicker = configured && canManage && (picking || !connected);

  const websitesKey = ["umamiWebsites", projectId];
  const websitesQuery = useQuery({
    queryKey: websitesKey,
    queryFn: () => listUmamiWebsites({ data: { projectId } }),
    enabled: showPicker,
    // The card has its own Retry; the default 3 retries leave the picker
    // loading for up to a minute.
    retry: false,
  });

  // Seeds the connection before the refetch lands, so the card doesn't flash
  // back to the picker (and rerun discovery) in between.
  const afterChange = (update: Partial<UmamiConnection>) => {
    queryClient.setQueryData(connectionOptions.queryKey, (current) =>
      current ? { ...current, ...update } : current,
    );
    // The next picker opens on a fresh discovery.
    queryClient.removeQueries({ queryKey: websitesKey });
    void queryClient.invalidateQueries({
      queryKey: connectionOptions.queryKey,
    });
    // The dashboard card would otherwise keep the previous website's numbers.
    void queryClient.invalidateQueries({
      queryKey: ["dashboardActivation", projectId],
    });
    void queryClient.invalidateQueries({
      queryKey: ["dashboardUmamiReport", projectId],
    });
    setPicking(false);
  };
  const connectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: (websiteId: string) =>
      setUmamiWebsite({
        data: {
          projectId,
          websiteId,
          // Umami websites have no time zone; reports use the browser's.
          timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
      }),
    onSuccess: (saved) => {
      toast.success("Umami connected");
      afterChange({ connected: true, ...saved });
    },
  });
  const disconnectMutation = useMutation({
    meta: { errorToast: false },
    mutationFn: () => disconnectUmami({ data: { projectId } }),
    onSuccess: () => {
      toast.success("Umami disconnected from this project");
      afterChange({ connected: false, websiteId: null });
    },
    onSettled: () => setConfirmingDisconnect(false),
  });
  const mutationError = connectMutation.error ?? disconnectMutation.error;
  const titleId = React.useId();

  return (
    <Panel className="o-ws-gcard" labelledBy={titleId}>
      <header className="o-ws-gcard-head">
        <ChartBarIcon className="o-ws-gcard-logo" aria-hidden />
        <h2 className="o-panel-title" id={titleId}>
          Umami
        </h2>
        {connection ? (
          <span
            className="o-ws-status"
            data-tone={connected ? "ok" : undefined}
          >
            {connected
              ? "Connected"
              : configured
                ? "Not connected"
                : "Not configured"}
          </span>
        ) : null}
      </header>
      <div className="o-ws-gcard-body">
        {connectionQuery.isPending ? (
          <div
            role="status"
            aria-label="Loading connection"
            className="o-ws-gcard-wait"
          >
            <span className="o-ghost" style={{ width: "62%" }} />
            <span className="o-ghost" style={{ width: 120, height: 28 }} />
          </div>
        ) : !connection ? (
          <RetryNote
            error={connectionQuery.error}
            fallback="Couldn't check this project's connection."
            onRetry={() => void connectionQuery.refetch()}
            retrying={connectionQuery.isFetching}
          />
        ) : !configured ? (
          <p className="o-ws-gcard-desc">
            Umami isn&apos;t set up on this OpenSEO deployment.{" "}
            <SafeExternalLink
              url={UMAMI_SETUP_DOCS_URL}
              label="Open setup guide"
              className="o-ws-link"
            />
          </p>
        ) : showPicker ? (
          <UmamiWebsitePicker
            key={connection.websiteId ?? "new"}
            initialWebsiteId={connection.websiteId}
            loading={websitesQuery.isPending}
            error={websitesQuery.isError ? websitesQuery.error : null}
            websites={websitesQuery.data?.websites ?? []}
            onRetry={() => void websitesQuery.refetch()}
            retrying={websitesQuery.isFetching}
            saving={connectMutation.isPending}
            saveLabel={connected ? "Save website" : "Connect"}
            onSave={(websiteId) => connectMutation.mutate(websiteId)}
            onCancel={
              connected
                ? () => {
                    setPicking(false);
                    connectMutation.reset();
                  }
                : undefined
            }
          />
        ) : connected ? (
          <>
            <div className="o-ws-gcard-prop">
              <p className="o-ws-gcard-prop-name">{connection.websiteName}</p>
              <p className="o-ws-gcard-prop-meta">
                {connection.websiteDomain ? (
                  <span>{connection.websiteDomain}</span>
                ) : null}
                <span>Time zone {connection.timeZone}</span>
              </p>
            </div>
            {canManage ? (
              <fieldset
                disabled={disconnectMutation.isPending}
                className="o-ws-gcard-actions"
              >
                <Btn
                  variant="quiet"
                  size="sm"
                  className="o-ws-quiet-danger"
                  onClick={() => {
                    disconnectMutation.reset();
                    setConfirmingDisconnect(true);
                  }}
                >
                  Disconnect project
                </Btn>
                <Btn
                  size="sm"
                  onClick={() => {
                    connectMutation.reset();
                    disconnectMutation.reset();
                    setPicking(true);
                  }}
                >
                  Change website
                </Btn>
              </fieldset>
            ) : null}
          </>
        ) : (
          <p className="o-ws-gcard-desc">
            No Umami website is connected to this project.
          </p>
        )}
        {mutationError ? (
          <div className="o-ws-note o-ws-note-bad" role="alert">
            <span className="o-ws-note-text">
              {getStandardErrorMessage(mutationError)}
            </span>
          </div>
        ) : null}
        {configured && !canManage ? (
          <p className="o-ws-gcard-hint">
            Ask an organization owner or admin to change this project&rsquo;s
            connection.
          </p>
        ) : null}
      </div>
      {confirmingDisconnect ? (
        <ConfirmAction
          title="Disconnect Umami?"
          confirmLabel="Disconnect"
          pending={disconnectMutation.isPending}
          onConfirm={() => disconnectMutation.mutate()}
          onClose={() => setConfirmingDisconnect(false)}
        >
          This project stops reading analytics from{" "}
          {connection?.websiteName ?? "its Umami website"}. Nothing changes in
          Umami, and you can connect it again later.
        </ConfirmAction>
      ) : null}
    </Panel>
  );
}

function RetryNote({
  error,
  fallback,
  onRetry,
  retrying,
}: {
  error: unknown;
  fallback: string;
  onRetry: () => void;
  retrying: boolean;
}) {
  return (
    <div className="o-ws-note o-ws-note-bad" role="alert">
      <span className="o-ws-note-text">
        {getStandardErrorMessage(error, fallback)}
      </span>
      <span className="o-ws-note-action">
        <Btn
          variant="quiet"
          size="sm"
          icon={<ArrowClockwiseIcon aria-hidden />}
          pending={retrying}
          onClick={onRetry}
        >
          Retry
        </Btn>
      </span>
    </div>
  );
}

function UmamiWebsitePicker({
  initialWebsiteId,
  loading,
  error,
  websites,
  onRetry,
  retrying,
  saving,
  saveLabel,
  onSave,
  onCancel,
}: {
  initialWebsiteId: string | null;
  loading: boolean;
  error: unknown;
  websites: UmamiWebsite[];
  onRetry: () => void;
  retrying: boolean;
  saving: boolean;
  saveLabel: string;
  onSave: (websiteId: string) => void;
  onCancel?: () => void;
}) {
  const [choice, setChoice] = React.useState(initialWebsiteId);
  const items = websites.map((website) => ({
    value: website.id,
    label: websiteLabel(website),
  }));
  // A saved website the key can no longer see is not preselected.
  const websiteId = items.some((item) => item.value === choice) ? choice : null;

  if (loading) {
    return (
      <div
        role="status"
        aria-label="Loading websites"
        className="o-ws-gcard-wait"
      >
        <span className="o-ghost" style={{ width: "100%" }} />
        <span className="o-ghost" style={{ width: 96, height: 28 }} />
      </div>
    );
  }
  if (error) {
    return (
      <RetryNote
        error={error}
        fallback="Couldn't load websites from Umami."
        onRetry={onRetry}
        retrying={retrying}
      />
    );
  }

  const cancelButton = onCancel ? (
    <Btn variant="quiet" size="sm" disabled={saving} onClick={onCancel}>
      Cancel
    </Btn>
  ) : null;

  if (items.length === 0) {
    return (
      <>
        <p className="o-ws-gcard-desc">
          The Umami API key on this deployment can&apos;t see any websites.{" "}
          <SafeExternalLink
            url={UMAMI_SETUP_DOCS_URL}
            label="Open setup guide"
            className="o-ws-link"
          />
        </p>
        {cancelButton ? (
          <div className="o-ws-gcard-actions">{cancelButton}</div>
        ) : null}
      </>
    );
  }

  return (
    <fieldset disabled={saving} className="o-ws-gcard-picker">
      <Select items={items} value={websiteId} onValueChange={setChoice}>
        <SelectTrigger className="w-full" aria-label="Umami website">
          <SelectValue placeholder="Choose a website" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <div className="o-ws-gcard-actions">
        {cancelButton}
        <Btn
          variant="primary"
          size="sm"
          pending={saving}
          disabled={!websiteId}
          onClick={() => websiteId && onSave(websiteId)}
        >
          {saveLabel}
        </Btn>
      </div>
    </fieldset>
  );
}
