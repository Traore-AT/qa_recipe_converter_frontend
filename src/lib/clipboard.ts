/**
 * Copie un texte dans le presse-papiers. Utilise l'API moderne quand elle est disponible
 * (contexte sécurisé), sinon une zone de texte temporaire. Retourne `false` en cas d'échec.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Permission refusée ou contexte non sécurisé (HTTP) : on tente la méthode de repli.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.appendChild(area);
  area.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    area.remove();
  }
}

