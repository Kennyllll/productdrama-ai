export const SHORT_PROP_RULE = "Show only the featured product, props explicitly required by this shot, and approved set dressing. Do not invent extra objects, gifts, boxes or accessories, or copy them from unrelated references. A theme, style or reference image is not permission to add a prop.";
export const allowedPropPrompt = (setDressing?: string) =>
  `${SHORT_PROP_RULE}\nApproved set dressing: ${setDressing || "none specified"}`;
export const PROP_ISSUE_PREFIX = "未安排的道具：";
export const isUnscriptedPropIssue = (issue: string) => issue.startsWith(PROP_ISSUE_PREFIX);
export const SHORT_PROP_CHECK = `Never flag approved room architecture, furniture or decor as an extra prop, even if omitted from the shot description or the 3D view. Judge whether an object is allowed separately from where it is placed. Report only clearly visible objects outside the allowed list and not required by the script, in Chinese starting with "${PROP_ISSUE_PREFIX}". A holiday by itself does not authorize a gift box.`;
