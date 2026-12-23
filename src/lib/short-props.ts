export const SHORT_PROP_RULE = "Show only the featured product, props explicitly required by this shot, and approved set dressing. Do not invent extra objects, gifts, boxes or accessories, or copy them from unrelated references.";
export const PROP_ISSUE_PREFIX = "未安排的道具：";
export const isUnscriptedPropIssue = (issue: string) => issue.startsWith(PROP_ISSUE_PREFIX);
export const SHORT_PROP_CHECK = `${SHORT_PROP_RULE} If an extra prop is clearly visible, report it in Chinese starting with "${PROP_ISSUE_PREFIX}" and name the object. A holiday by itself does not authorize a gift box.`;
