/**
 * Tailored pre-written remark options for each review/inspection workflow.
 * Selected items (and optional "Others" custom text) are joined with "; "
 * so they remain compact and readable in SMS alerts, banners, and audit logs.
 */

export const REMARKS_SEPARATOR = "; ";

export const AGRI_PERMIT_REMARKS = [
    {
        id: "approve",
        title: "Approval / Verification",
        tone: "positive",
        options: [
            {
                value: "All submitted documents are valid and verified.",
                label: "All documents valid & verified",
            },
            {
                value: "Application details and barangay endorsement confirmed.",
                label: "Application & endorsement confirmed",
            },
        ],
    },
    {
        id: "issue",
        title: "Return / Issues Found",
        tone: "issue",
        options: [
            {
                value: "One or more uploaded documents are expired.",
                label: "Expired documents",
            },
            {
                value: "Livestock Handler's License details do not match the applicant.",
                label: "Handler's License mismatch",
            },
            {
                value: "Transport carrier accreditation or plate number details are invalid.",
                label: "Carrier accreditation / plate invalid",
            },
            {
                value: "Certificate of Immediate Slaughter (CIS) is missing or illegible.",
                label: "CIS missing or illegible",
            },
            {
                value: "Barangay Endorsement Certificate is missing or illegible.",
                label: "Barangay Endorsement missing or illegible",
            },
            {
                value: "Uploaded documents are incomplete, blurry, or low resolution.",
                label: "Incomplete or blurry documents",
            },
            {
                value: "Origin or swine headcount details do not match supporting documents.",
                label: "Origin / headcount mismatch",
            },
        ],
    },
];

export const OPV_PERMIT_REMARKS = [
    {
        id: "approve",
        title: "Approval / Health Clearance",
        tone: "positive",
        options: [
            {
                value: "All health documents and Municipal AIC are verified and cleared.",
                label: "Health docs & AIC verified",
            },
            {
                value: "Veterinary Health Certificate and Transportation Pass verified.",
                label: "Health Certificate & Transport Pass verified",
            },
        ],
    },
    {
        id: "issue",
        title: "Return / Rejection Reasons",
        tone: "issue",
        options: [
            {
                value: "Municipal Animal Inspection Certificate (AIC) details are invalid or mismatched.",
                label: "AIC invalid or mismatched",
            },
            {
                value: "One or more uploaded documents are expired.",
                label: "Expired documents",
            },
            {
                value: "Certificate of Immediate Slaughter (CIS) is missing or illegible.",
                label: "CIS missing or illegible",
            },
            {
                value: "Livestock Handler's License or Transport Carrier details do not match.",
                label: "Handler / Carrier details mismatch",
            },
            {
                value: "Uploaded documents are incomplete, blurry, or low resolution.",
                label: "Incomplete or blurry documents",
            },
            {
                value: "Biosecurity or ASF quarantine restriction applies to the origin area.",
                label: "Biosecurity / ASF restriction",
            },
            {
                value: "Swine health clearance requirements are not met.",
                label: "Health clearance not met",
            },
        ],
    },
];

export const KYC_DOCUMENT_REMARKS = [
    {
        id: "approve",
        title: "Approval",
        tone: "positive",
        options: [
            {
                value: "All standing documents (Handler's License and Transport License/OR-CR) are valid and verified.",
                label: "Standing documents valid & verified",
            },
        ],
    },
    {
        id: "issue",
        title: "Not Approved Reasons",
        tone: "issue",
        options: [
            {
                value: "Handler's License (BAI) is expired.",
                label: "Handler's License expired",
            },
            {
                value: "Transport License / Vehicle OR-CR is expired.",
                label: "Transport License / OR-CR expired",
            },
            {
                value: "Handler's License name or details do not match the registered farmer.",
                label: "Handler's License mismatch",
            },
            {
                value: "Transport License / OR-CR details do not match the declared vehicle.",
                label: "Transport License / OR-CR mismatch",
            },
            {
                value: "Uploaded document image is blurry, cropped, or unreadable.",
                label: "Blurry, cropped, or unreadable",
            },
            {
                value: "Wrong document uploaded for the required category.",
                label: "Wrong document uploaded",
            },
        ],
    },
];

export const INSPECTOR_CHECKPOINT_REMARKS = [
    {
        id: "pass",
        title: "Clear / Normal Inspection",
        tone: "positive",
        options: [
            {
                value: "Permit verified, livestock healthy, and headcount matches.",
                label: "Permit verified & livestock healthy",
            },
            {
                value: "Transport carrier and driver details match the issued permit.",
                label: "Carrier & driver match permit",
            },
            {
                value: "Biosecurity and sanitation requirements observed.",
                label: "Biosecurity & sanitation observed",
            },
        ],
    },
    {
        id: "issue",
        title: "Observations / Discrepancies",
        tone: "issue",
        options: [
            {
                value: "Headcount discrepancy observed during physical check.",
                label: "Headcount discrepancy",
            },
            {
                value: "Vehicle plate number or carrier differs from permit record.",
                label: "Plate number / carrier mismatch",
            },
            {
                value: "Animals show signs of stress or require veterinary attention.",
                label: "Livestock stress / vet attention needed",
            },
            {
                value: "Supporting hardcopy documents incomplete at checkpoint.",
                label: "Incomplete hardcopy documents",
            },
        ],
    },
];

/**
 * Joins selected preset remark strings and optional custom "Others" text
 * into a single semicolon-separated string.
 */
export function composeRemarks(selectedPresets, includeOther, otherText) {
    const parts = [...selectedPresets];
    const trimmedOther = (otherText || "").trim();
    if (includeOther && trimmedOther) {
        parts.push(trimmedOther);
    }
    return parts.join(REMARKS_SEPARATOR);
}

/**
 * Parses an existing remarks string back into matching presets + custom "Others" text.
 */
export function parseRemarks(rawValue, groups) {
    if (!rawValue || !rawValue.trim()) {
        return { selected: [], includeOther: false, otherText: "" };
    }

    const knownValues = new Set(
        groups.flatMap((g) => g.options.map((opt) => opt.value))
    );

    const parts = rawValue
        .split(";")
        .map((p) => p.trim())
        .filter(Boolean);

    const selected = [];
    const customParts = [];

    for (const part of parts) {
        if (knownValues.has(part)) {
            if (!selected.includes(part)) selected.push(part);
        } else {
            customParts.push(part);
        }
    }

    const otherText = customParts.join(REMARKS_SEPARATOR);
    return {
        selected,
        includeOther: customParts.length > 0,
        otherText,
    };
}
