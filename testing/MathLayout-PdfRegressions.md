## Example 1: Layout "cols=auto" does not wrap tightly in pdf export

::: {cols=auto valign=center align=center gap=12}
```smiles
CC(=O)O
```
|||
$$+$$
|||
```smiles
OCC
```
|||
$$\rightleftharpoons$$
|||
```smiles
CC(=O)OCC
```
:::

## Example 2: Layout "width=auto" prints overlapping and outside right margin in pdf export

::: {cols=3 border col2="width=auto" valign=center}
```smiles
CC(=O)O
```
|||
$$+$$
|||
```smiles
OCC
```
:::

## Example 3: Math wider than page with right tag doesn't print the tag in pdf export

$$
\begin{aligned}
\mathcal{L}(\theta) ={}& -\sum_{i=1}^{n} \log p(y_i \mid x_i, \theta) + \lambda_1 \lVert\theta\rVert_1 + \lambda_2 \lVert\theta\rVert_2^2 + \alpha\,\mathrm{tr}(\Sigma^{-1}S) + \beta\,\log\det(\Sigma) + \gamma\,\mathrm{KL}(q(z) \mathbin\Vert p(z)) + \delta\,\mathbb{E}_{z\sim q(z)}[\lVert f_\theta(z) - y\rVert_2^2] \tag{5}
\end{aligned}
$$

```math {leqno}
\begin{aligned}
\mathcal{L}(\theta) ={}& -\sum_{i=1}^{n} \log p(y_i \mid x_i, \theta) + \lambda_1 \lVert\theta\rVert_1 + \lambda_2 \lVert\theta\rVert_2^2 + \alpha\,\mathrm{tr}(\Sigma^{-1}S) + \beta\,\log\det(\Sigma) + \gamma\,\mathrm{KL}(q(z) \mathbin\Vert p(z)) + \delta\,\mathbb{E}_{z\sim q(z)}[\lVert f_\theta(z) - y\rVert_2^2] \tag{5}
\end{aligned}
```

$$
\begin{aligned}
\mathcal{L}(\theta) ={}& -\sum_{i=1}^{n} \log p(y_i \mid x_i, \theta) + \lambda_1 \lVert\theta\rVert_1 + \lambda_2 \lVert\theta\rVert_2^2 + \alpha\,\mathrm{tr}(\Sigma^{-1}S) + \beta\,\log\det(\Sigma) + \gamma\,\mathrm{KL}(q(z) \mathbin\Vert p(z)) + \delta\,\mathbb{E}_{z\sim q(z)}[\lVert f_\theta(z) - y\rVert_2^2]
\end{aligned}
$$

## Example 4: Math with left tag in layout does not left-align the tag correct in pdf export

::: {cols=4 border}
```math {leqno}
\frac{x^2}{y^2}\tag{7}
```
|||
```math {align=left leqno}
\frac{x^2}{y^2}\tag{7}
```
|||
```math {align=center leqno}
\frac{x^2}{y^2}\tag{7}
```
|||
```math {align=right leqno}
\frac{x^2}{y^2}\tag{7}
```
:::

## Example 5: Math with right tag in layout does not right-align the tag correct in pdf export

::: {cols=4 border}
```math
\frac{x^2}{y^2}\tag{7}
```
|||
```math {align=left}
\frac{x^2}{y^2}\tag{7}
```
|||
```math {align=center}
\frac{x^2}{y^2}\tag{7}
```
|||
```math {align=right}
\frac{x^2}{y^2}\tag{7}
```
:::

## Example 6: Inline chemistry is sometimes followed by whitespace causing wide space before next word or punctuation in pdf export

Water: $\ce{H2O}$ and sulfuric acid: $\ce{H2SO4}$. Glucose: $\ce{C6H12O6}$.
