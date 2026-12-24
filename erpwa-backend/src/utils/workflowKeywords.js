/** The same text typed on different phones: quotes, spaces, case, end marks. */
export const normalizeKeyword = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[‘’ʼ`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\s.!?]+$/, "");

/**
 * Each keyword is a whole phrase, so it may contain commas. Chatbots saved
 * before keywords became a list have one text for all of them.
 */
export function getKeywords(workflow) {
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  const list = nodes.find((n) => n.type === "start")?.data?.keywords;
  return (Array.isArray(list) ? list : [workflow.triggerKeyword])
    .map(normalizeKeyword)
    .filter(Boolean);
}

/** The older "hi, hello" format, where a comma separated the keywords. */
function getCommaKeywords(workflow) {
  const nodes = Array.isArray(workflow.nodes) ? workflow.nodes : [];
  if (Array.isArray(nodes.find((n) => n.type === "start")?.data?.keywords)) {
    return [];
  }
  return String(workflow.triggerKeyword ?? "")
    .split(",")
    .map(normalizeKeyword)
    .filter(Boolean);
}

/** The chatbot a message starts. A whole phrase wins over a part of one. */
export function findWorkflowByText(workflows, text) {
  const wanted = normalizeKeyword(text);
  if (!wanted) return undefined;
  return (
    workflows.find((wf) => getKeywords(wf).includes(wanted)) ||
    workflows.find((wf) => getCommaKeywords(wf).includes(wanted))
  );
}
