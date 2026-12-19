import Image from "next/image";
import Link from "next/link";

export function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="brand" aria-label="EquipSense home">
      <Image src="/mark.svg" width={36} height={36} alt="" priority />
      {!compact && <span>EquipSense</span>}
    </Link>
  );
}
