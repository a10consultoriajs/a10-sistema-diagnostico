// Servidor da fazenda (Supabase). A URL e a chave pública (publishable) podem ficar no código:
// sozinhas não dão acesso a nenhum dado. O acesso exige o login de um usuário do sistema, que
// libera uma chave própria para cada aparelho (ver fmr_login em docs/schema.sql).
const FARM_SERVER = {
  url: 'https://xewkuxlidzxvdgdmzgme.supabase.co',
  key: 'sb_publishable_yuBo3PO9Si822ll32RyOPg_m_OGBO-o',
};

// Para testes, um servidor diferente pode ser indicado em localStorage "fmr_server".
export function server() {
  try { const o = JSON.parse(localStorage.getItem('fmr_server') || 'null'); if (o?.url && o?.key) return o; } catch { }
  return FARM_SERVER.url ? FARM_SERVER : null;
}
