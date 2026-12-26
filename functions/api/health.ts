/** GET /api/health — 基本健康檢查（唔好泄漏環境變數） */
export const onRequestGet: PagesFunction = async () => {
  return Response.json(
    {
      ok: true,
      name: '九格半',
      mark: '9½',
      time: new Date().toISOString(),
    },
    { headers: { 'cache-control': 'no-store' } },
  );
};
