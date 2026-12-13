"""Generate larger EasyQECC Trihex presets using the Trihex 6 tiling."""

import json
from math import sqrt
from pathlib import Path

CORNERS = ((2, 0), (1, 1), (-1, 1), (-2, 0), (-1, -1), (1, -1))
HEIGHT_UNIT = sqrt(3)


def trihex_graph(width, height):
    """Return the shared hexagon corners, face centers, and rim and spoke edges."""
    corners = {}
    faces = []
    centers = [(3 * q, q + 2 * r) for r in range(height) for q in range(width)]
    # Use integer lattice coordinates to identify corners shared by adjacent hexagons.
    for x, y in centers:
        faces.append([
            corners.setdefault((x + dx, y + dy), len(corners))
            for dx, dy in CORNERS
        ])

    edges = set()
    for center, face in enumerate(faces, start=len(corners)):
        for i, vertex in enumerate(face):
            edges.add(tuple(sorted((vertex, face[(i + 1) % len(face)]))))
            edges.add((vertex, center))
    coords = [(x, y * HEIGHT_UNIT) for x, y in [*corners, *centers]]
    return coords, sorted(edges)


def write_preset(graphs_dir, side):
    cells = side * side
    graph_id = f"trihex-{cells}"
    coords, edges = trihex_graph(side, side)
    n_vertices = len(coords)
    lines = [
        f"# name: {graph_id}",
        f"# {side}x{side} honeycomb parallelogram with a vertex and six spokes in each hexagon.",
        f"# |V|={n_vertices}, |E|={len(edges)} hard edges.",
        f"# Face centers: {n_vertices - cells}..{n_vertices - 1}",
        "#",
    ]
    lines.extend(f"# xy {vertex} {x:.6f} {y:.6f}" for vertex, (x, y) in enumerate(coords))
    lines.extend(["#", "# --- hard edges (rim + spokes) ---"])
    lines.extend(f"{a} {b}" for a, b in edges)
    el = "\n".join(lines) + "\n"

    graph = {
        "coords": [[round(x, 2), round(y, 2)] for x, y in coords],
        "edges": edges,
        "el": el,
        "id": graph_id,
        "n_vertices": n_vertices,
        "name": graph_id,
        "vertices": list(range(n_vertices)),
    }
    (graphs_dir / f"{graph_id}.el").write_text(el)
    (graphs_dir / f"{graph_id}.json").write_text(json.dumps(graph, indent=2) + "\n")
    return {
        "group": "local",
        "id": graph_id,
        "label": f"Trihex {cells} ({side}×{side})",
        "n_qubits": n_vertices,
    }


def main():
    site = Path(__file__).resolve().parents[1] / "EasyQECC"
    catalog_path = site / "presets.json"
    catalog = json.loads(catalog_path.read_text())
    new_presets = [write_preset(site / "graphs", side) for side in (3, 4, 5, 6)]
    new_ids = {preset["id"] for preset in new_presets}
    catalog["presets"] = [p for p in catalog["presets"] if p["id"] not in new_ids] + new_presets
    catalog_path.write_text(json.dumps(catalog, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
