// Display probabilities in their original units. The simulation, exported
// JSON and Stim channels always receive the unrounded value.
const superscript="⁰¹²³⁴⁵⁶⁷⁸⁹";
export function powerOfTen(exponent) {
  return "10"+[...String(exponent)].map(c=>c==="-"?"⁻":superscript[Number(c)]).join("");
}

export function scientific(value,precision=5) {
  if(!Number.isFinite(value) || value<0) return "—";
  if(value===0 || value===1) return String(value);
  // Preserve the difference between one failure and all failures, even
  // with 10^8 shots. Also carry a rounded mantissa of 10 into the exponent.
  if(value<1 && value>.9999) precision=Math.max(precision,Math.min(16,1-Math.floor(Math.log10(1-value))));
  const [coefficient,power]=value.toExponential(precision-1).split("e");
  return Number(coefficient)+" × "+powerOfTen(Number(power));
}

export function errorInterval(run) {
  if(!run.interval || !run.shots || run.rate==null) return null;
  // Avoid an artificial positive endpoint from Wilson roundoff at zero.
  return [run.failures===0?0:run.interval[0],run.rate===1?1:run.interval[1]];
}

export function intervalText(run) {
  const interval=errorInterval(run);
  return interval?interval.map(x=>scientific(x,4)).join(" – "):"—";
}

// Keep a typed coefficient stable across repeated decade steps. Multiplying
// the binary float directly can drift above a model limit on the return trip.
export function shiftDecade(value,change) {
  if(!(value>0) || !Number.isFinite(value)) return NaN;
  const [n,e]=value.toExponential().split("e");
  return Number(n+"e"+(Number(e)+change));
}
