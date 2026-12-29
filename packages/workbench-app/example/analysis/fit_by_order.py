"""Scaling exponent of each order of mammals (AnAge data)."""
import numpy as np
import pandas as pd
import matplotlib.pyplot as plt
from scipy import stats

# %% Load the species with a measured metabolic rate
data = pd.read_csv("data/anage-metabolism.csv")
mammals = data[data["class"] == "Mammalia"]

# %% Fit each order with at least 12 species
rows = []
for order, group in mammals.groupby("order"):
    if len(group) < 12:
        continue
    fit = stats.linregress(np.log10(group.body_mass_g), np.log10(group.metabolic_rate_w))
    rows.append((order, len(group), fit.slope, 1.96 * fit.stderr))
orders = pd.DataFrame(rows, columns=["order", "species", "b", "ci"]).sort_values("b")
print(orders.round(3).to_string(index=False))

# %% Plot
fig, ax = plt.subplots(figsize=(5.4, 3.6))
ax.errorbar(orders.b, orders.order, xerr=orders.ci, fmt="o", color="#0f766e")
ax.axvline(3 / 4, ls="--", color="#d97706", label="3/4")
ax.axvline(2 / 3, ls=":", color="#64748b", label="2/3")
ax.set_xlabel("Scaling exponent b")
ax.legend(frameon=False)
fig.tight_layout()
plt.show()
