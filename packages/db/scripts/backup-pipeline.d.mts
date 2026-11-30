type Spec = { cmd: string; args: string[]; env: Record<string, string> };
export function runEncryptPipeline(options: { producer: Spec; gpg: Spec; partialPath: string; passphrase: Buffer }): Promise<{
  ok: boolean;
  producerCode: number | null;
  gpgCode: number | null;
  producerErr: string;
  gpgErr: string;
}>;
export function runDecryptPipeline(options: { gpg: Spec; consumer: Spec; passphrase: Buffer; errLines?: number }): Promise<{
  ok: boolean;
  gpgCode: number | null;
  consumerCode: number | null;
  out: string;
  consumerErr: string;
  gpgErr: string;
}>;
