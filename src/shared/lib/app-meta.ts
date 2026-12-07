/**
 * Static metadata shown in the report header.
 * Bump these in one place when the document template version changes.
 */
export const APP_VERSION = "02";
export const DOC_CODE_NO = "GL/F-780-001";
export const DOC_LAST_MODIFIED = "02/01/2026";

/**
 * Document control for the QUOTATION template.
 *
 * Kept separate from the analysis-report values above because each controlled
 * document carries its own code, version, and revision date — the code
 * follows the `GL/F-<family>-<seq>` convention, so the quotation's `710`
 * family is distinct from the report's `780`.
 *
 * `QUOTATION_DOC_LAST_MODIFIED` is the day the quotation TEMPLATE was last
 * revised, not the day a given quotation was last edited. It is bumped by
 * hand alongside the version, in the same way as `DOC_LAST_MODIFIED`.
 */
export const QUOTATION_DOC_VERSION = "03";
export const QUOTATION_DOC_CODE_NO = "GL/F-710-003";
export const QUOTATION_DOC_LAST_MODIFIED = "07/12/2026";
