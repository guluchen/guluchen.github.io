// Likelihood lookup on the fixed circuit's independent DEM terms. An address
// contains only detector bits. Logical masks are *predictions* from the model.
function add(votes, logical, weight) {
  votes.set(logical,(votes.get(logical) ?? 0)+weight);
}

function winner(votes) {
  let best=0, choice=null;
  for (const weight of votes.values()) best=Math.max(best,weight);
  for (const [logical,weight] of votes) {
    if (weight>=best*(1-1e-12) && (choice===null || logical<choice)) choice=logical;
  }
  return choice;  // null means a miss, distinct from a predicted zero mask.
}

// Materialize sparse rows for small circuits. Multiply odds rather than raw
// probabilities because the probability of no event is common to every term.
function precompute(terms) {
  const table=new Map();
  function vote(address, logical, weight) {
    if (!table.has(address)) table.set(address,new Map());
    add(table.get(address),logical,weight);
  }
  vote(0n,0n,1);
  for (let i=0;i<terms.length;i++) {
    const a=terms[i];
    vote(a.syndrome,a.logical,a.odds);
    for (let j=0;j<i;j++) {
      const b=terms[j];
      vote(a.syndrome^b.syndrome,a.logical^b.logical,a.odds*b.odds);
    }
  }
  for (const [address,votes] of table) table.set(address,winner(votes));
  return address=>table.get(address) ?? null;
}

// For larger circuits index the single terms once. The second term must
// have address S xor first. Build only queried rows, with the same votes as
// the precomputed LUT. score() caches the result, including misses.
function indexed(terms) {
  const singles=new Map();
  for (const t of terms) {
    if (!singles.has(t.syndrome)) singles.set(t.syndrome,[]);
    singles.get(t.syndrome).push(t);
  }
  return address=>{
    const votes=new Map();
    if (!address) add(votes,0n,1);
    for (const t of singles.get(address) ?? []) add(votes,t.logical,t.odds);
    for (const a of terms) {
      const others=singles.get(address^a.syndrome);
      if (!others) continue;
      for (const b of others) {
        if (b.index>=a.index) break;
        add(votes,a.logical^b.logical,a.odds*b.odds);
      }
    }
    return winner(votes);
  };
}

export function buildLookup(columns) {
  const terms=columns.filter(c=>c.p!==0).map(({syndrome,logical,p},index)=>{
    if (!(p>0 && p<1)) throw Error("Invalid LUT event probability.");
    return {syndrome,logical,odds:p/(1-p),index};
  });
  // Keep the temporary maps small on phones. This only changes storage,
  // never the set of hypotheses or the scoring rule.
  return terms.length<=400 ? precompute(terms) : indexed(terms);
}
