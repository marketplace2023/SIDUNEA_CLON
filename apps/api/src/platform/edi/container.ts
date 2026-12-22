export function validContainer(number: string) {
  if (!/^[A-Z]{3}[UJZ]\d{7}$/.test(number)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const letter = number.charCodeAt(i) - 65;
    const value =
      i < 4 ? 10 + letter + Math.floor((letter + 9) / 10) : Number(number[i]);
    sum += value * 2 ** i;
  }
  return (sum % 11) % 10 === Number(number[10]);
}
