# 42intra-

Userscript Tampermonkey pour l'accueil de l'intra 42 : masque des blocs et ajoute un bloc présence avec objectif hebdomadaire et un ratio de reviews. Les blocs peuvent être réorganisés et redimensionnés, et des thèmes de couleur sont disponibles dans les réglages (⚙). L'accueil de `code.42.tech` redirige vers celui de l'intra.

Sur les profils (le tien sur `/student/me` et ceux des autres), un bloc **Projets & examens** liste ses projets et examens validés, du plus récent au plus ancien (date au survol), piscine exclue (projets et examens). En dessous, une frise place chaque validation dans le temps avec un drapeau à son nom (plein : projet, contour : examen) pour voir son rythme. Elle se zoome à la molette (ou − / +), se déplace en glissant de gauche à droite, et ⟲ ou un double-clic la remet en entier ; ses tentatives ratées ne sont pas visibles, l'intra ne les montre qu'à toi. La liste est lue sur la page Skills, telle que l'intra l'affiche : aucune requête n'est faite sur l'autre étudiant et rien de lui n'est gardé après la page. Le ⚙ en bas à droite du profil permet de masquer chaque bloc et de les réorganiser en tuiles comme sur l'accueil (glisser pour déplacer, tirer le coin pour redimensionner). Ton profil et ceux des autres gardent chacun leur disposition.

**Installation :** ouvrir [42monkey.user.js](https://raw.githubusercontent.com/louisdumon/42intra-/main/42monkey.user.js) avec Tampermonkey installé.

**Publier une mise à jour :** augmenter `@version` dans `42monkey.user.js`, puis pousser sur `main`.
