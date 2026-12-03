export function getInitials(fullName) {
  const parts = (fullName || "P").trim().split(/\s+/);
  if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  return (fullName || "P").substring(0, 2).toUpperCase();
}
