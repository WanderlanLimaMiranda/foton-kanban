/** Marca Fóton com o selo do produto; troca o logotipo conforme o tema. */
export function Brand() {
  return (
    <>
      <img className="claro" src="/logo-foton-claro.png" alt="Fóton" height={20} />
      <img className="escuro" src="/logo-foton-escuro.gif" alt="Fóton" height={20} />
      <span>Kanban</span>
    </>
  );
}
