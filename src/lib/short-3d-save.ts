type Write = () => Promise<{ error?: string }>;

export async function short3dSave({
  layout, composition, angle,
}: {
  layout: Write;
  composition: Write;
  angle?: Write;
}): Promise<{ error?: string }> {
  const steps = [
    ["机位没存上", layout],
    ["机位已保存，但 3D 构图没存上", composition],
    ["3D 构图已保存，但同角度产品图没存上", angle],
  ] as const;
  for (const [label, write] of steps) {
    if (!write) continue;
    try {
      const { error } = await write();
      if (error) return { error: `${label}：${error}` };
    } catch {
      return { error: `${label}：操作没有完成，请重试；如果还不行，刷新页面再试` };
    }
  }
  return {};
}
