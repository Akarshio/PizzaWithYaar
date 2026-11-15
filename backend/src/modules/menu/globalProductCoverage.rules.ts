export type GlobalProductCoverageReportStatus =
  | "MAPPED"
  | "CONFIRMED_NOT_SOLD"
  | "MISSING_MAPPING"
  | "KEY_MISMATCH"
  | "AMBIGUOUS_MAPPING"
  | "INACTIVE_MAPPING"
  | "MAPPING_CONFLICT"
  | "STALE_TARGET_KEY"
  | "NO_ACTIVE_OUTLETS";

export type GlobalProductCoveragePersistedStatus =
  | "not_sold"
  | "review_required"
  | "reactivation_review_required";

export const isGlobalProductMappingOwner = (role: unknown): boolean => role === "owner";

export const validateGlobalProductCoverageReason = (value: unknown): string => {
  const reason = typeof value === "string" ? value.trim() : "";
  if (reason.length < 8 || reason.length > 500) {
    throw new Error("Provide a reason between 8 and 500 characters");
  }
  return reason;
};

export const classifyGlobalProductCoverageStatus = (input: {
  exactCount: number;
  candidateCount: number;
  exactIsActive?: boolean;
  hasNotSoldConfirmation: boolean;
  requiresReactivationReview: boolean;
}): GlobalProductCoverageReportStatus => {
  const { exactCount, candidateCount, exactIsActive, hasNotSoldConfirmation, requiresReactivationReview } = input;

  if (exactCount + candidateCount > 1) return "AMBIGUOUS_MAPPING";
  if (requiresReactivationReview) return "MAPPING_CONFLICT";
  if (exactCount === 0 && candidateCount === 1) return "KEY_MISMATCH";
  if (exactCount === 1 && exactIsActive === false) {
    return hasNotSoldConfirmation ? "CONFIRMED_NOT_SOLD" : "INACTIVE_MAPPING";
  }
  if (exactCount === 1 && exactIsActive === true) {
    return hasNotSoldConfirmation ? "MAPPING_CONFLICT" : "MAPPED";
  }
  if (hasNotSoldConfirmation) return "CONFIRMED_NOT_SOLD";
  return "MISSING_MAPPING";
};

/**
 * A Not Offered declaration is valid only when there is no equivalent mapped
 * candidate, and any exact key holder is the single inactive MenuItem shown by
 * the INACTIVE_MAPPING report. Active and ambiguous mappings stay blocked.
 */
export const assertNotOfferedConfirmationTarget = (input: {
  exactCount: number;
  candidateCount: number;
  exactIsActive?: boolean;
}): "missing_mapping" | "inactive_mapping" => {
  const { exactCount, candidateCount, exactIsActive } = input;
  if (exactCount + candidateCount > 1) {
    throw new Error("Cannot confirm Not Offered: this outlet has ambiguous menu mappings for the selected global product key");
  }
  if (candidateCount > 0) {
    throw new Error("Cannot confirm Not Offered: an existing MenuItem may match this global product key. Resolve its mapping first.");
  }
  if (exactCount === 1) {
    if (exactIsActive !== false) {
      throw new Error("Cannot confirm Not Offered: the mapped MenuItem is active. Deactivate/manage it through the existing Menu controls, then review the mapping again.");
    }
    return "inactive_mapping";
  }
  return "missing_mapping";
};

export const shouldInvalidateNotOfferedOnReactivation = (input: {
  previousActive: boolean;
  nextActive: boolean;
  globalProductKey?: string | null;
}): boolean =>
  input.previousActive === false && input.nextActive === true && Boolean(input.globalProductKey?.trim());

export const buildReactivationReviewUpdate = (input: {
  adminId: string;
  menuItemId: string;
  menuItemName: string;
  at: Date;
}) => {
  const reason = `MenuItem "${input.menuItemName}" (${input.menuItemId}) was reactivated. The previous Not Offered confirmation is invalidated and requires Owner review.`;
  return {
    $set: {
      status: "reactivation_review_required" as const,
      reason,
      confirmedBy: input.adminId,
      confirmedAt: input.at,
    },
    $push: {
      history: {
        action: "invalidated_on_reactivation" as const,
        reason,
        adminId: input.adminId,
        at: input.at,
      },
    },
  };
};

export const buildReopenCoverageUpdate = (input: {
  reason: string;
  adminId: string;
  at: Date;
}) => ({
  $set: {
    status: "review_required" as const,
    reason: input.reason,
    confirmedBy: input.adminId,
    confirmedAt: input.at,
  },
  $push: {
    history: {
      action: "reopened_for_mapping" as const,
      reason: input.reason,
      adminId: input.adminId,
      at: input.at,
    },
  },
});

const ISSUE_STATUSES = new Set<GlobalProductCoverageReportStatus>([
  "MISSING_MAPPING",
  "KEY_MISMATCH",
  "AMBIGUOUS_MAPPING",
  "INACTIVE_MAPPING",
  "MAPPING_CONFLICT",
  "STALE_TARGET_KEY",
  "NO_ACTIVE_OUTLETS",
]);

export const collectGlobalProductCoverageIssues = <T extends { status: string }>(
  entries: T[],
): T[] => entries.filter((entry) => ISSUE_STATUSES.has(entry.status as GlobalProductCoverageReportStatus));

/** Public customer menu queries must continue to exclude every inactive item. */
export const buildCustomerMenuAvailabilityFilter = <T>(outletId: T) => ({
  outletId,
  active: true as const,
});
