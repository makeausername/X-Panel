// Fresh installations have their own named data directory. Never replace an existing owner.
export function freshName() {
  const label = process.env.XP_FRESH_LABEL ?? "";
  if (label && !/^[a-z0-9-]{1,40}$/.test(label))
    throw Error("Invalid test label / 测试标识无效");
  return label ? "first-run-" + label : "first-run";
}
