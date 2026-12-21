# Aerographic romand

Version romande (Suisse, canton de Vaud) d'[Aerographic](https://forge.apps.education.fr/professeurherve/aerographic), l'application libre d'Hervé Allesant pour s'entraîner au geste graphique sur tablette.

Adaptation romande et contact : Jean-François Blondelle, jeanfrancois.blondelle@edu-vd.ch

## Ce qui change par rapport à l'original

* **Cursive romande (liée)** par défaut : police *NE FR Typo Libre* des cantons de Neuchâtel et de Fribourg (licence libre, CC0), qui reproduit le modèle d'écriture liée enseigné en Suisse romande.
* **Script (bâton)** : police *Andika* de SIL International (licence SIL OFL, voir `polices/Andika-OFL.txt`), pensée pour les lecteurs débutants.
* Les polices françaises d'origine (BelleAllure, Marelle) ont été retirées : seuls les deux modèles romands sont proposés.
* Le modèle invisible qui sert à noter le tracé est aligné sur le texte gris affiché, quelles que soient les proportions de la police.
* Un mot trop long est réduit pour tenir dans le cadre.
* Le dossier `test/` contient la version d'essai, publiée à côté de la version des élèves.

* **Série de mots** : on peut taper jusqu'à 10 mots séparés par des virgules. L'élève passe au mot suivant seulement après un tracé à 3 étoiles. Le QR code contient toute la série.

* **Tracé guidé** (version test ; cursive romande : lettres a c d e i l m n o u pour l'instant ; bâton : tout l'alphabet) : au-dessus du cadre, un modèle montre les points de départ numérotés et le sens des traits par des flèches, et se remplit en vert au fur et à mesure. Le trait n'avance que s'il suit le chemin dans l'ordre et le bon sens, en passant par le haut de chaque jambage repassé (u, n, m...) ; sinon il s'efface, le modèle clignote en rouge et l'élève reprend au point vert. Les points et accents se font après le mot. Tracés cursifs décrits d'après la fiche de référence CIIP de l'écriture liée.

Lien direct : `?mot=chat,vélo&police=NEFRTypo&taille=grande` (police : Capitales, Andika ou NEFRTypo ; taille : petite, moyenne ou grande ; ajouter `&mode=guide` pour le tracé guidé).

---

## Texte de l'application d'origine


**Aerographic** est une application web minimaliste et éducative conçue en bidouIAnt avec Claude et Deepseek. Elle sert pour l'entraînement au geste graphique et à la calligraphie sur tablettes tactiles. Elle permet aux utilisateurs de tracer un mot de leur choix en suivant un modèle semi-transparent, et évalue instantanément leur performance de tracé.

---

## Licence
Cette application est sous licence GNU GPL.

## Fonctionnalités Principales

* **Entraînement Personnalisé :** L'utilisateur entre le mot qu'il souhaite pratiquer. ou bien reçoit le lien (ou le QRcode) pour son entrainement.
* **Sélection de Police :** Choix entre plusieurs polices de calligraphie (`BelleAllure CE`, `CM`, `GS`) pour varier les styles d'entraînement.
* **Tracé Multi-Couleur :** Chaque tracé continu (entre le contact et le lever du doigt/souris) est affiché dans une couleur différente pour aider à visualiser la décomposition du geste.
* **Évaluation géométrique :** l'application compare le tracé au modèle dans les deux directions et restitue une appréciation simple de zéro à trois étoiles.
* **Partage Facilité par QR Code :** Génération d'un QR code contenant l'URL de l'exercice pour partager rapidement le mot et la police sélectionnés.

---

## Logique d'évaluation

### Principe

Le modèle est échantillonné de manière homogène et comparé aux segments géométriques du geste. L'évaluation combine la distance du modèle vers le geste et celle du geste vers le modèle : une partie oubliée, un trait éloigné ou une boucle superflue dégrade donc le résultat. Les distances sont normalisées par une hauteur de référence commune afin de conserver un comportement comparable entre les lettres et sur tous les écrans.

Le résultat principal est qualitatif : **Excellent tracé !**, **Bon tracé !**, **À améliorer…** ou **Essaie encore**, accompagné de zéro à trois étoiles. Il ne dépend d'aucun bonus de fluidité, de couverture ou de nombre de traits.

### Détails techniques

Le modèle est d'abord converti en ligne médiane, puis chaque lettre est échantillonnée en exactement 100 points régulièrement espacés selon la longueur des segments. Le geste de l'utilisateur est traité comme un ensemble de segments ; la fréquence des événements pointeur ne constitue donc pas le nombre d'observations.

Pour chaque point du modèle, la distance minimale au geste est réduite d'un rayon de tolérance égal à 10 % de la hauteur d'une majuscule standard (`H`) dans la police active. Cette même hauteur de référence est appliquée à toutes les lettres du mot, afin que les minuscules sans hampe ne soient pas évaluées avec une tolérance artificiellement réduite. L'écart résiduel est normalisé par cette hauteur, puis élevé au carré. La somme des 100 valeurs obtenues constitue la statistique `Q` de la lettre.

Le même calcul est appliqué dans le sens du geste vers le modèle. Cette seconde direction est nécessaire pour distinguer un tracé conforme d'un gribouillage qui passerait près de tous les points du modèle tout en ajoutant de grandes boucles. Les deux résultats restent exclusivement géométriques ; aucun ancien bonus n'est réintroduit.

L'interprétation utilise une distribution de type chi². Les points voisins n'étant pas indépendants, les degrés de liberté effectifs et le facteur d'échelle sont des paramètres de calibration, et non les paramètres d'un test théorique exact. Ils sont regroupés avec le rayon de tolérance et les niveaux 95 %, 99 % et 99,9 % dans `EVALUATION_THRESHOLDS`.

Le code du panneau de calibration est conservé en commentaire dans `index.html`. Il peut être réactivé temporairement pour afficher les mesures détaillées de chaque lettre.

---

## Installation et Utilisation

L'application reste statique : le fichier HTML principal charge le moteur d'évaluation JavaScript, sans étape de compilation.

### Pré-requis

Un **Navigateur Moderne :** Nécessite un navigateur supportant les API Canvas et les filtres CSS (`blur()`).

### Instructions d'utilisation

1.  Entrez un mot dans le champ **"Entrez un mot à tracer..."**.
2.  Sélectionnez la police souhaitée dans la liste déroulante.
3.  Cliquez sur **Commencer**.
4.  Utilisez votre doigt, stylet ou la souris pour tracer par-dessus le modèle gris dans la zone de dessin.
5.  Cliquez sur **✓ Valider** pour afficher l'appréciation.
6.  (Optionnel) Cliquez sur **QR code** pour générer un code d'accès direct à l'exercice en cours pour vos élèves.

---

## Auteurs et Contact

* **Application :** Hervé ALLESANT
* **Polices :** Jean Boyault
* **Contact :** herve.allesant@ac-aix-marseille.fr
* **Hébergement :** Forge des communs numériques éducatifs.
