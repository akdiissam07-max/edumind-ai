# Diagrammes UML

Relations de persistance du catalogue et de la revue vidéo.

```mermaid
classDiagram
  Matiere "0..1" <-- "0..*" Examen : catalogue
  Salle "1" <-- "0..*" Examen : réservation
  Examen "1" <-- "0..*" ObservationVideo : périmètre
  ObservationVideo "1" <-- "0..*" RevueVideo : historique
  Compte "1" <-- "0..*" RevueVideo : auteur
```

Les diagrammes suivants présentent les flux métier.

## Cas d'utilisation

```mermaid
flowchart LR
 G[Gestionnaire des examens]
 S[Surveillant]
 O[Opérateur ML]
 subgraph E[ExamWatch]
 A([Gérer les salles])
 B([Planifier les examens])
 C([Affecter les étudiants])
 D([Consulter les places])
 F([Charger une vidéo])
 H([Analyser un extrait])
 I([Consulter les alertes])
 J([Examiner ou écarter une alerte])
 K([Annoter les images])
 L([Entraîner les modèles])
 M([Comparer les modèles])
 N([Exporter les résultats])
 end
 G --- A & B & C & D
 S --- F & H & I & J
 O --- K & L & M & N
```

## Séquence : analyse et vérification

```mermaid
sequenceDiagram
 actor S as Surveillant
 participant W as Interface Web
 participant A as API Node.js
 participant B as ML Bridge
 participant P as Python
 participant D as SQLite
 S->>W: Charger vidéo et sélectionner région et modèle
 W->>A: Envoyer les images
 A->>B: Demander une prédiction
 B->>P: Exécuter le modèle
 alt Modèle indisponible
 P-->>B: Refus
 B-->>A: Erreur
 A-->>W: Message explicite
 else Modèle entraîné
 P-->>B: Classifications
 B-->>A: Résultats
 opt Événement ciblé
 A->>D: Enregistrer alerte expérimentale
 end
 A-->>W: Résultats
 W-->>S: Présenter alertes
 S->>W: Examiner ou écarter
 W->>A: Décision humaine
 A->>D: Mettre à jour le statut
 A-->>W: Confirmation
 end
```

## Classes métier et ML

```mermaid
classDiagram
 class Salle {
 +int id
 +String nom
 +int capacite
 }
 class Examen {
 +int id
 +String matiere
 +DateTime debut
 +DateTime fin
 +String etat
 }
 class Etudiant {
 +int id
 +String nom
 +String prenom
 +String matricule
 +String groupe
 +String promotion
 +DateTime archiveLe
 }
 class Place {
 +int numero
 }
 class Affectation
 class ListeInscriptions
 class Inscription
 class Camera {
 +String nom
 }
 class SessionSurveillance
 class Video
 class Annotation {
 +float timestamp
 +String classe
 +String groupe
 +String partition
 }
 class Alerte {
 +int id
 +String type
 +String statut
 }
 class DecisionHumaine
 class MoteurML {
 +entrainer()
 +predire()
 +evaluer()
 }
 class ModeleML {
 <<abstract>>
 +entrainer()
 +predire()
 }
 class KNN
 class SVM
 class DecisionTree
 class CNN
 class ResultatEvaluation {
 +float accuracy
 +float precision
 +float recall
 +float f1Macro
 }
 Salle "1" -- "0..*" Examen
 Salle "1" *-- "1..*" Place
 Salle "1" -- "0..*" Camera
 Examen "1" -- "0..1" ListeInscriptions
 ListeInscriptions "1" -- "0..*" Inscription
 Etudiant "1" -- "0..*" Inscription
 Examen "1" -- "0..*" Affectation
 Etudiant "1" -- "0..*" Affectation
 Place "1" -- "0..*" Affectation
 Examen "1" -- "0..*" SessionSurveillance
 SessionSurveillance "1" -- "0..*" Alerte
 SessionSurveillance ..> Video
 Video "1" -- "0..*" Annotation
 Alerte "1" -- "0..1" DecisionHumaine
 MoteurML ..> Annotation
 MoteurML --> ModeleML
 ModeleML <|-- KNN
 ModeleML <|-- SVM
 ModeleML <|-- DecisionTree
 ModeleML <|-- CNN
 ModeleML "1" -- "0..*" ResultatEvaluation
```

Les classes, attributs et cardinalités sont proposés pour la conception ; ils ne garantissent pas l'existence de tables ou classes identiques dans le code.
