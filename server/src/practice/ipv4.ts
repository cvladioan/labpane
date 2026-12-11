// IPv4 helpers for generators and answer checking.
export const ipToInt = (ip: string) => ip.split('.').reduce((a, o) => (a << 8) + Number(o), 0) >>> 0;
export const intToIp = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.');
export const maskInt = (prefix: number) => (prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0);
export const maskOf = (prefix: number) => intToIp(maskInt(prefix));
export const wildcardOf = (prefix: number) => intToIp(~maskInt(prefix) >>> 0);
export const networkOf = (ip: string, prefix: number) => intToIp((ipToInt(ip) & maskInt(prefix)) >>> 0);
export const broadcastOf = (ip: string, prefix: number) => intToIp(((ipToInt(ip) & maskInt(prefix)) | (~maskInt(prefix) >>> 0)) >>> 0);
export const usableHosts = (prefix: number) => (prefix >= 31 ? (prefix === 31 ? 2 : 1) : 2 ** (32 - prefix) - 2);
export const inSubnet = (ip: string, net: string, prefix: number) => ((ipToInt(ip) & maskInt(prefix)) >>> 0) === ((ipToInt(net) & maskInt(prefix)) >>> 0);
export const prefixOfMask = (mask: string) => {
  const n = ipToInt(mask);
  let p = 0;
  while (p < 32 && n & (0x80000000 >>> p)) p++;
  return maskInt(p) === n ? p : -1;
};
export const isIp = (s: string) => /^(\d{1,3})(\.\d{1,3}){3}$/.test(s) && s.split('.').every((o) => Number(o) <= 255);
