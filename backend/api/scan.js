// Vercel function: virus scan for uploads (see src/scan.ts). vercel-build puts ClamAV in clamav/.
import handler from "../dist/scan.js";

export default handler;
