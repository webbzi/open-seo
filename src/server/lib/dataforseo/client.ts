/* eslint-disable max-lines -- the one DataForSEO metering seam: every paid entry, and its hosted and self-hosted branches side by side */
import type { CreditFeature } from "@/shared/billing-credit-features";
import { creditsForProviderUsd } from "@/shared/billing";
import {
  getOrCreateOrganizationCustomer,
  reserveUsageCredits,
  settleUsageCredits,
} from "@/server/billing/subscription";
import type { BillingCustomerContext } from "@/server/billing/subscription";
import { ProjectDataforseoBudgetService } from "@/server/features/projects/services/ProjectDataforseoBudgetService";
import {
  type DataforseoDispatch,
  trackDataforseoDispatch,
} from "@/server/lib/dataforseo/core";
import {
  DataforseoChargedTaskError,
  type DataforseoApiCallCost,
  type DataforseoApiResponse,
  invalidFieldName,
} from "@/server/lib/dataforseo/envelope";
import { dataforseoPricing } from "@/server/lib/dataforseo/pricing";
import { isProjectDataforseoRefusal } from "@/server/lib/dataforseo/projectBudgetRefusal";
import {
  fetchBusinessListingsSearch,
  fetchMyBusinessInfo,
  fetchQuestionsAnswers,
  postGoogleReviewsTask,
  postMyBusinessUpdatesTask,
} from "@/server/lib/dataforseo/business";
import {
  fetchBacklinksHistory,
  fetchBacklinksRows,
  fetchBacklinksSummary,
  fetchDomainPagesSummary,
  fetchReferringDomains,
} from "@/server/lib/dataforseo/backlinks";
import {
  fetchDomainRankOverview,
  fetchKeywordIdeas,
  fetchKeywordOverview,
  fetchKeywordSuggestions,
  fetchRankedKeywords,
  fetchRelatedKeywords,
  fetchRelevantPages,
  fetchSerpCompetitors,
} from "@/server/lib/dataforseo/labs";
import {
  fetchAdsKeywordIdeas,
  fetchAdsSearchVolume,
} from "@/server/lib/dataforseo/google-ads";
import {
  fetchLiveSerp,
  fetchLocalSerp,
  postLocalSerpTasks,
  postSerpTask,
  type SerpTaskQuery,
  postRankCheckTasks,
} from "@/server/lib/dataforseo/serp";
import { fetchLighthouseResult } from "@/server/lib/dataforseo/lighthouse";
import { resolveGotoUrls } from "@/server/lib/dataforseo/appendix";
import {
  fetchLlmAggregatedMetrics,
  fetchLlmCrossAggregatedMetrics,
  fetchLlmMentionsSearch,
  fetchLlmResponse,
  fetchLlmTopPages,
} from "@/server/lib/dataforseo/ai";
import {
  fetchAiTrackingLiveAnswer,
  postAiTrackingTasks,
} from "@/server/lib/dataforseo/ai-tracking";
import {
  postAiTrackingTasksOnHold,
  settleAiTrackingHold,
  type AiTrackingHold,
} from "@/server/lib/dataforseo/ai-tracking-billing";
import {
  inDataforseoSlot,
  settleAfterCalls,
} from "@/server/lib/dataforseo/request-slots";
import { isHostedServerAuthMode } from "@/server/lib/runtime-env";
import { AppError } from "@/server/lib/errors";

/**
 * The customer every paid DataForSEO call is made for. Hosted mode bills the
 * organization's credits; self-hosted mode meters the project's own budget,
 * so a caller without an authorized project cannot build a client.
 * `runId` labels the project ledger rows of a workflow run (rank check, AI
 * visibility run, site audit) so its spend can be traced back to it.
 */
export type ProjectBillingCustomer = BillingCustomerContext & {
  projectId: string;
  runId?: string;
};

/**
 * Wraps a section fetcher with billing metering. Each entry on the client is
 * `meter(customer, "section.entry", fetchX, dataforseoPricing.section.x,
 * defaultFeature)`, which returns a function with the fetcher's own input type
 * and resolves to its unwrapped `.data`.
 *
 * `operation` labels the call in the project ledger. `estimateRawUsd` is
 * required: it is the upper bound reserved before the call, so an entry cannot
 * be added without a price (see pricing.ts).
 *
 * `defaultFeature` goes on the hold: Autumn keeps the hold and its settle as
 * separate events, so a feature set only at settle reads as "Other". Callers
 * can override it with `creditFeature` in the input (fetchers ignore it).
 */
function meter<I, T>(
  customer: ProjectBillingCustomer,
  operation: string,
  fetcher: (input: I) => Promise<DataforseoApiResponse<T>>,
  estimateRawUsd: (input: I) => number,
  defaultFeature: CreditFeature,
): (input: I & { creditFeature?: CreditFeature }) => Promise<T> {
  return (input) =>
    meterDataforseoCall(
      customer,
      operation,
      () => fetcher(input),
      estimateRawUsd(input),
      input.creditFeature ?? defaultFeature,
    );
}

export function createDataforseoClient(customer: ProjectBillingCustomer) {
  return {
    business: {
      businessListings: meter(
        customer,
        "business.businessListings",
        fetchBusinessListingsSearch,
        dataforseoPricing.business.businessListings,
        "local_seo",
      ),
      questionsAnswers: meter(
        customer,
        "business.questionsAnswers",
        fetchQuestionsAnswers,
        dataforseoPricing.business.questionsAnswers,
        "local_seo",
      ),
      myBusinessInfo: meter(
        customer,
        "business.myBusinessInfo",
        fetchMyBusinessInfo,
        dataforseoPricing.business.myBusinessInfo,
        "local_seo",
      ),
      // task_post is where DataForSEO charges; collection runs unmetered
      // through fetchBusinessDataTaskResult (see index.ts).
      reviewsTaskPost: meter(
        customer,
        "business.reviewsTaskPost",
        postGoogleReviewsTask,
        dataforseoPricing.business.reviewsTaskPost,
        "local_seo",
      ),
      updatesTaskPost: meter(
        customer,
        "business.updatesTaskPost",
        postMyBusinessUpdatesTask,
        dataforseoPricing.business.updatesTaskPost,
        "local_seo",
      ),
    },
    backlinks: {
      summary: meter(
        customer,
        "backlinks.summary",
        fetchBacklinksSummary,
        dataforseoPricing.backlinks.summary,
        "backlinks",
      ),
      rows: meter(
        customer,
        "backlinks.rows",
        fetchBacklinksRows,
        dataforseoPricing.backlinks.rows,
        "backlinks",
      ),
      referringDomains: meter(
        customer,
        "backlinks.referringDomains",
        fetchReferringDomains,
        dataforseoPricing.backlinks.referringDomains,
        "backlinks",
      ),
      domainPages: meter(
        customer,
        "backlinks.domainPages",
        fetchDomainPagesSummary,
        dataforseoPricing.backlinks.domainPages,
        "backlinks",
      ),
      history: meter(
        customer,
        "backlinks.history",
        fetchBacklinksHistory,
        dataforseoPricing.backlinks.history,
        "backlinks",
      ),
    },
    keywords: {
      related: meter(
        customer,
        "keywords.related",
        fetchRelatedKeywords,
        dataforseoPricing.keywords.related,
        "keyword_research",
      ),
      suggestions: meter(
        customer,
        "keywords.suggestions",
        fetchKeywordSuggestions,
        dataforseoPricing.keywords.suggestions,
        "keyword_research",
      ),
      ideas: meter(
        customer,
        "keywords.ideas",
        fetchKeywordIdeas,
        dataforseoPricing.keywords.ideas,
        "keyword_research",
      ),
      // Google Ads endpoints for countries Labs doesn't support.
      adsIdeas: meter(
        customer,
        "keywords.adsIdeas",
        fetchAdsKeywordIdeas,
        dataforseoPricing.keywords.adsIdeas,
        "keyword_research",
      ),
      adsSearchVolume: meter(
        customer,
        "keywords.adsSearchVolume",
        fetchAdsSearchVolume,
        dataforseoPricing.keywords.adsSearchVolume,
        "keyword_research",
      ),
    },
    domain: {
      rankOverview: meter(
        customer,
        "domain.rankOverview",
        fetchDomainRankOverview,
        dataforseoPricing.domain.rankOverview,
        "domain_overview",
      ),
      rankedKeywords: meter(
        customer,
        "domain.rankedKeywords",
        fetchRankedKeywords,
        dataforseoPricing.domain.rankedKeywords,
        "domain_overview",
      ),
      relevantPages: meter(
        customer,
        "domain.relevantPages",
        fetchRelevantPages,
        dataforseoPricing.domain.relevantPages,
        "domain_overview",
      ),
    },
    serp: {
      // Self-hosted website research's live searches (hosted bills them
      // through the research task instead).
      live: meter(
        customer,
        "serp.live",
        fetchLiveSerp,
        dataforseoPricing.serp.live,
        "keyword_research",
      ),
      // Posts each query's search; one credit hold covers the batch, and each
      // query is placed and refused as its own hold would be (see
      // meterDataforseoCalls). DataForSEO bills task_post, collection is free.
      // Resolves per query, in order.
      taskPostBatch: (inputs: SerpTaskQuery[]) =>
        meterDataforseoCalls(
          customer,
          "serp.taskPostBatch",
          inputs.map((input) => () => postSerpTask(input)),
          inputs.map((input) => dataforseoPricing.serp.taskPost(input)),
          "keyword_research",
        ),
      // Posts up to 100 queued rank check tasks; one metered charge covers the
      // whole batch (DataForSEO bills task_post at post time, collection is
      // free).
      rankCheckTaskPost: meter(
        customer,
        "serp.rankCheckTaskPost",
        postRankCheckTasks,
        dataforseoPricing.serp.rankCheckTaskPost,
        "rank_tracking",
      ),
      // Replaces a rank check's google.com/goto result URLs with the pages
      // they lead to; billed per request of up to 100 URLs.
      gotoUrls: meter(
        customer,
        "serp.gotoUrls",
        resolveGotoUrls,
        dataforseoPricing.serp.gotoUrls,
        "rank_tracking",
      ),
      local: meter(
        customer,
        "serp.local",
        fetchLocalSerp,
        dataforseoPricing.serp.local,
        "local_seo",
      ),
      // Live Maps searches for a Local SEO check, one per grid point; one
      // credit hold covers the batch.
      localBatch: (inputs: Parameters<typeof fetchLocalSerp>[0][]) =>
        meterDataforseoCalls(
          customer,
          "serp.localBatch",
          inputs.map((input) => () => fetchLocalSerp(input)),
          inputs.map((input) => dataforseoPricing.serp.local(input)),
          "local_seo",
        ),
      // One queued Maps task per rank grid point; one metered charge covers
      // them all (DataForSEO bills task_post, collection is free).
      localTaskPost: meter(
        customer,
        "serp.localTaskPost",
        postLocalSerpTasks,
        dataforseoPricing.serp.localTaskPost,
        "local_seo",
      ),
    },
    labs: {
      // Callers (e.g. the keyword-metrics MCP tool) can attribute the spend to
      // their own feature by passing `creditFeature` in the input; defaults to
      // rank_tracking when omitted.
      keywordOverview: meter(
        customer,
        "labs.keywordOverview",
        fetchKeywordOverview,
        dataforseoPricing.labs.keywordOverview,
        "rank_tracking",
      ),
      serpCompetitors: meter(
        customer,
        "labs.serpCompetitors",
        fetchSerpCompetitors,
        dataforseoPricing.labs.serpCompetitors,
        "keyword_research",
      ),
    },
    lighthouse: {
      live: meter(
        customer,
        "lighthouse.live",
        fetchLighthouseResult,
        dataforseoPricing.lighthouse.live,
        "site_audit",
      ),
    },
    aiSearch: {
      mentionsSearch: meter(
        customer,
        "aiSearch.mentionsSearch",
        fetchLlmMentionsSearch,
        dataforseoPricing.aiSearch.mentionsSearch,
        "ai_citations",
      ),
      aggregatedMetrics: meter(
        customer,
        "aiSearch.aggregatedMetrics",
        fetchLlmAggregatedMetrics,
        dataforseoPricing.aiSearch.aggregatedMetrics,
        "ai_citations",
      ),
      topPages: meter(
        customer,
        "aiSearch.topPages",
        fetchLlmTopPages,
        dataforseoPricing.aiSearch.topPages,
        "ai_citations",
      ),
      crossAggregatedMetrics: meter(
        customer,
        "aiSearch.crossAggregatedMetrics",
        fetchLlmCrossAggregatedMetrics,
        dataforseoPricing.aiSearch.crossAggregatedMetrics,
        "ai_citations",
      ),
      llmResponse: meter(
        customer,
        "aiSearch.llmResponse",
        fetchLlmResponse,
        dataforseoPricing.aiSearch.llmResponse,
        "ai_prompt_responses",
      ),
      // Posts up to 100 tracked prompts for one engine on an open credit
      // hold. DataForSEO bills task_post, but the customer pays only for the
      // answers that arrive: the caller settles the hold with
      // settleTrackingHold once collection ends. Self-hosted, the project
      // ledger records what DataForSEO billed at post time, with no hold.
      trackingTaskPost: async (
        input: Parameters<typeof postAiTrackingTasksOnHold>[1],
      ) => {
        if (await isHostedServerAuthMode()) {
          return postAiTrackingTasksOnHold(customer, input);
        }
        const tasks = await meterDataforseoCall(
          customer,
          "aiSearch.trackingTaskPost",
          () => postAiTrackingTasks(input),
          dataforseoPricing.aiSearch.trackingTaskPost(input),
          "ai_prompt_responses",
        );
        return { tasks, hold: null };
      },
      settleTrackingHold: (input: {
        hold: AiTrackingHold;
        /** One per task whose answer arrived. */
        costs: number[];
      }) => settleAiTrackingHold(customer, input),
      // A manual run's live answers share one credit hold and one settle (see
      // meterDataforseoCalls). Resolves per call, in order.
      trackingLiveBatch: (
        inputs: Parameters<typeof fetchAiTrackingLiveAnswer>[0][],
      ) =>
        meterDataforseoCalls(
          customer,
          "aiSearch.trackingLiveBatch",
          inputs.map((input) => () => fetchAiTrackingLiveAnswer(input)),
          inputs.map((input) => dataforseoPricing.aiSearch.trackingLive(input)),
          "ai_prompt_responses",
        ),
    },
  } as const;
}

/**
 * The one seam every DataForSEO charge passes through. Hosted mode meters the
 * organization's credits; self-hosted mode meters the project's budget in raw
 * provider USD (see meterProjectDataforseoCalls).
 *
 * Hosted order: reserve the estimate on the org's credits -> provider calls ->
 * settle the hold on their real cost. The hold is atomic in Autumn, so concurrent
 * calls cannot all pass on one stale balance reading. In a request the
 * results return before the settle, which runs after the response
 * (settleAfterCalls): the hold already covers the calls, and the settle never
 * throws, so the customer needn't wait on Autumn.
 *
 * A batch of calls shares one hold and one settle per credit pool it draws
 * on, with each call placed and refused as its own hold would be (see
 * reserveUsageCredits): holding and settling per call sent up to 40 Autumn
 * requests per rank check batch, and enough of them hit the SDK's timeout to
 * drop charges.
 */
async function meterDataforseoCalls<T>(
  customer: ProjectBillingCustomer,
  operation: string,
  executes: Array<() => Promise<DataforseoApiResponse<T>>>,
  estimatesUsd: number[],
  creditFeature: CreditFeature,
): Promise<PromiseSettledResult<T>[]> {
  if (executes.length === 0) return [];
  const isHostedMode = await isHostedServerAuthMode();

  if (!isHostedMode) {
    return meterProjectDataforseoCalls(
      customer,
      operation,
      executes,
      estimatesUsd,
      creditFeature,
    );
  }

  const callCredits = estimatesUsd.map((usd) => creditsForProviderUsd(usd));
  const billingCustomer = await getOrCreateOrganizationCustomer(customer);
  const { holds, refusedCalls } = await reserveUsageCredits({
    customer,
    customerId: billingCustomer.id,
    callCredits,
    creditFeature,
  });

  const billed: Array<DataforseoApiCallCost | null> = executes.map(() => null);
  return settleAfterCalls(
    Promise.allSettled(
      executes.map(async (execute, index) => {
        if (refusedCalls.includes(index)) {
          throw new AppError("INSUFFICIENT_CREDITS");
        }
        try {
          const result = await execute();
          billed[index] = result.billing;
          return result.data;
        } catch (error) {
          // Transport / auth / upstream failure: nothing was billed.
          if (!(error instanceof DataforseoChargedTaskError)) throw error;
          // A malformed request (DataForSEO "Invalid Field: ...") that
          // DataForSEO did not bill returns no value to the customer, so don't
          // charge — surface it as a non-reportable VALIDATION_ERROR. If
          // DataForSEO still billed us (costUsd > 0), charge that cost so the
          // spend stays metered and visible instead of silently eaten.
          if (error.isInvalidField && error.billing.costUsd <= 0) {
            // Non-reportable, so this is the only record. The field name, not
            // the message, which quotes the value that was sent.
            console.warn("dataforseo.invalid-field", {
              event: "dataforseo.invalid-field",
              path: `/${error.billing.path.join("/")}`,
              field: invalidFieldName(error.message),
            });
            throw new AppError("VALIDATION_ERROR", error.message);
          }
          billed[index] = error.billing;
          throw error;
        }
      }),
    ),
    // Both holds of a split batch at once, so their finalizes share the time
    // a Worker gets after its response.
    async () => {
      await Promise.all(
        holds.map((hold) =>
          settleUsageCredits({
            customer,
            hold,
            creditFeature,
            costs: hold.callIndexes
              .map((index) => billed[index])
              .filter((cost) => cost !== null),
          }),
        ),
      );
    },
  );
}

type SettleOutcome = Parameters<
  typeof ProjectDataforseoBudgetService.settle
>[0]["outcomes"][number];

// A known cost completes the row. settle rejects the whole batch for a cost
// that is not a finite non-negative number, so an unreadable one is unknown.
function chargedOutcome(
  usageId: string,
  billing: DataforseoApiCallCost,
): SettleOutcome {
  return Number.isFinite(billing.costUsd) && billing.costUsd >= 0
    ? { usageId, kind: "charged", costUsd: billing.costUsd }
    : { usageId, kind: "unknown" };
}

// In order: a charged task carries its own cost; a parsed body's top-level
// cost is what DataForSEO charged for the request, even for a request-level
// refusal (account cost limit, funds, rate limits) answered with HTTP 200.
// Without either, a call is provably unbilled only if nothing left this
// Worker or DataForSEO refused it with an HTTP 4xx. Transport failures,
// timeouts, 5xx and unreadable answers may have been billed.
function failedOutcome(
  usageId: string,
  error: unknown,
  dispatch: DataforseoDispatch,
): SettleOutcome {
  if (error instanceof DataforseoChargedTaskError)
    return chargedOutcome(usageId, error.billing);
  if (dispatch.billing) return chargedOutcome(usageId, dispatch.billing);
  const unbilled =
    !dispatch.sent ||
    (dispatch.status !== null &&
      dispatch.status >= 400 &&
      dispatch.status < 500);
  return { usageId, kind: unbilled ? "released" : "unknown" };
}

/**
 * Self-hosted: one admission on the project's budget for the whole invocation,
 * one estimate per call, so a refusal rejects every call before any is sent.
 * Then the calls, then one settlement with each call's outcome. A known charge
 * completes its row; a call provably never billed releases it; anything else
 * leaves it pending, later reported as estimated.
 */
async function meterProjectDataforseoCalls<T>(
  customer: ProjectBillingCustomer,
  operation: string,
  executes: Array<() => Promise<DataforseoApiResponse<T>>>,
  estimatesUsd: number[],
  creditFeature: CreditFeature,
): Promise<PromiseSettledResult<T>[]> {
  // The type requires a project, but Workflow payloads are deserialized:
  // missing attribution is a bug, never permission to spend unmetered.
  if (!customer.projectId) {
    throw new Error(
      `DataForSEO ${operation} has no project to meter its spend against`,
    );
  }
  const scope = {
    organizationId: customer.organizationId,
    projectId: customer.projectId,
  };

  let usageIds: string[];
  try {
    ({ usageIds } = await ProjectDataforseoBudgetService.admit({
      ...scope,
      actorUserId: customer.userId,
      feature: creditFeature,
      operation,
      runId: customer.runId ?? null,
      estimatesUsd,
    }));
  } catch (error) {
    if (!isProjectDataforseoRefusal(error)) throw error;
    return executes.map(() => ({ status: "rejected", reason: error }));
  }

  const outcomes: SettleOutcome[] = [];
  return settleAfterCalls(
    Promise.allSettled(
      executes.map(async (execute, index) => {
        const usageId = usageIds[index];
        const dispatch: DataforseoDispatch = {
          sent: false,
          status: null,
          billing: null,
        };
        try {
          const result = await trackDataforseoDispatch(dispatch, execute);
          outcomes.push(chargedOutcome(usageId, result.billing));
          return result.data;
        } catch (error) {
          outcomes.push(failedOutcome(usageId, error, dispatch));
          throw error;
        }
      }),
    ),
    // The calls already happened: a lost settlement leaves their rows
    // pending (counted at their estimate), it must not fail the caller.
    async () => {
      try {
        await ProjectDataforseoBudgetService.settle({ ...scope, outcomes });
      } catch (error) {
        console.error("dataforseo.project-settle-failed", {
          ...scope,
          usageIds,
          error,
        });
      }
    },
  );
}

async function meterDataforseoCall<T>(
  customer: ProjectBillingCustomer,
  operation: string,
  execute: () => Promise<DataforseoApiResponse<T>>,
  estimateUsd: number,
  creditFeature: CreditFeature,
): Promise<T> {
  // Cap how many single calls run at once per request (request-slots.ts), so
  // a settle always has a connection. Batches skip the cap: the live ones run
  // only in Workflows, and the batch a request makes posts quick tasks.
  const [result] = await meterDataforseoCalls(
    customer,
    operation,
    [() => inDataforseoSlot(execute)],
    [estimateUsd],
    creditFeature,
  );
  if (result.status === "rejected") throw result.reason;
  return result.value;
}
