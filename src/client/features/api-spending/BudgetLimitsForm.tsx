import { revalidateLogic } from "@tanstack/react-form";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useId } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { useAppForm } from "@/client/components/form/useAppForm";
import { Btn, Switch } from "@/client/components/optic";
import { Row, Section } from "@/client/features/settings/optic/layout";
import { useCanManageBilling } from "@/client/features/team/organizationQueries";
import { getFieldError } from "@/client/lib/forms";
import { updateProjectDataforseoBudget } from "@/serverFunctions/projectDataforseoBudgets";
import {
  apiSpendingQueryKey,
  type ProjectApiSpending,
} from "./apiSpendingQueries";

// Limits are typed as text: empty means no limit, "0" is a limit that blocks
// all new paid usage. The two must never collapse into each other.
const limitField = z
  .string()
  .trim()
  .regex(/^(\d+(\.\d{1,2})?)?$/, "Enter dollars and cents, like 25 or 25.50.");

const limitsSchema = z.object({
  monthlyLimitUsd: limitField,
  totalLimitUsd: limitField,
  paused: z.boolean(),
});

type LimitsValues = z.infer<typeof limitsSchema>;

const toLimit = (value: string) =>
  value.trim() === "" ? null : Number(value.trim());

// Limits have at most two decimals, so toFixed(2) is exact.
const fromLimit = (limit: number | null) =>
  limit === null ? "" : limit.toFixed(2);

const LIMIT_HINT =
  "Leave empty for no limit. 0 stops all new paid usage. Lowering a limit never deletes usage.";

export function BudgetLimitsForm({
  projectId,
  summary,
}: {
  projectId: string;
  summary: ProjectApiSpending;
}) {
  const queryClient = useQueryClient();
  const canManage = useCanManageBilling();
  const monthlyId = useId();
  const totalId = useId();
  const pausedId = useId();

  const updateMutation = useMutation({
    mutationFn: (values: LimitsValues) =>
      updateProjectDataforseoBudget({
        data: {
          projectId,
          monthlyLimitUsd: toLimit(values.monthlyLimitUsd),
          totalLimitUsd: toLimit(values.totalLimitUsd),
          paused: values.paused,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: apiSpendingQueryKey });
      toast.success("API spending limits saved");
    },
  });

  const form = useAppForm({
    defaultValues: {
      monthlyLimitUsd: fromLimit(summary.monthlyLimitUsd),
      totalLimitUsd: fromLimit(summary.totalLimitUsd),
      paused: summary.paused,
    },
    validationLogic: revalidateLogic(),
    validators: { onDynamic: limitsSchema },
    onSubmit: async ({ value, formApi }) => {
      await updateMutation.mutateAsync(value);
      // The saved values are the new baseline, so Save disables again unless
      // an edit was made while the save ran.
      if (formApi.state.values === value) formApi.reset(value);
    },
  });

  const disabled = !canManage;

  return (
    <form.AppForm>
      <form.Form>
        <Section
          title="Limits"
          description="Monthly limits follow UTC calendar months. Limits are ceilings for this project, not a share of your DataForSEO balance."
          footer={
            canManage ? (
              <form.Subscribe
                selector={(state) => [state.isDefaultValue, state.isSubmitting]}
              >
                {([isDefaultValue, isSubmitting]) => (
                  // A never-configured project can save its defaults, which
                  // records an explicit "unlimited" choice.
                  <Btn
                    type="submit"
                    variant="primary"
                    disabled={isDefaultValue && summary.configured}
                    pending={isSubmitting}
                  >
                    Save limits
                  </Btn>
                )}
              </form.Subscribe>
            ) : (
              // Admins cannot change limits either, so not the generic
              // "owner or admin" hint.
              <p className="o-ws-muted">
                Only an organization owner can change these limits.
              </p>
            )
          }
        >
          <form.Field name="monthlyLimitUsd">
            {(field) => (
              <LimitRow
                id={monthlyId}
                label="Monthly limit"
                description={LIMIT_HINT}
                value={field.state.value}
                error={getFieldError(field.state.meta.errors)}
                disabled={disabled}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
              />
            )}
          </form.Field>
          <form.Field name="totalLimitUsd">
            {(field) => (
              <LimitRow
                id={totalId}
                label="Total limit"
                description="Covers all usage since tracking started, including any opening balance."
                value={field.state.value}
                error={getFieldError(field.state.meta.errors)}
                disabled={disabled}
                onChange={field.handleChange}
                onBlur={field.handleBlur}
              />
            )}
          </form.Field>
          <form.Field name="paused">
            {(field) => (
              <Row
                label="Pause paid DataForSEO usage"
                htmlFor={pausedId}
                description="New paid calls are refused. Calls already sent still finish, and saved results stay available."
              >
                <Switch
                  id={pausedId}
                  checked={field.state.value}
                  disabled={disabled}
                  onCheckedChange={field.handleChange}
                />
              </Row>
            )}
          </form.Field>
        </Section>
      </form.Form>
    </form.AppForm>
  );
}

function LimitRow({
  id,
  label,
  description,
  value,
  error,
  disabled,
  onChange,
  onBlur,
}: {
  id: string;
  label: string;
  description: string;
  value: string;
  error: string | null;
  disabled: boolean;
  onChange: (value: string) => void;
  onBlur: () => void;
}) {
  const hintId = `${id}-hint`;
  return (
    <Row
      field
      label={label}
      htmlFor={id}
      description={description}
      error={error}
      hintId={hintId}
    >
      <span className="o-ws-money" data-invalid={error ? "" : undefined}>
        <span aria-hidden>$</span>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          placeholder="No limit"
          value={value}
          disabled={disabled}
          aria-invalid={error !== null}
          aria-describedby={error ? hintId : undefined}
          onChange={(event) => onChange(event.target.value)}
          onBlur={onBlur}
        />
      </span>
    </Row>
  );
}
