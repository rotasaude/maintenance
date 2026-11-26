// Leitura de arquivo para o envio em base64 (sem o prefixo `data:`). Nada daqui
// persiste: o chamador mantém o resultado só em variável local.
export function readFileBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      resolve(text.slice(text.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("read_failed"));
    reader.readAsDataURL(file);
  });
}

// O teto é do chamador; igual ao teto passa.
export const fileTooLarge = (file: Blob, maxBytes: number): boolean => file.size > maxBytes;
