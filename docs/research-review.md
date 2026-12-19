# From measurements to a maintenance decision

## Condition monitoring and predictive maintenance

A monitoring system can flag an unusual operating state. Demonstrating that intervention reduces downtime requires different evidence. [Dadfarnia, Sharp and Herrmann (2025)](https://www.sciencedirect.com/science/article/abs/pii/S0278612525001669) reviewed 42 evaluations of condition monitoring in industrial maintenance. They highlight gaps in descriptions of the monitoring model, maintenance policy and economic analysis. Two systems with similar classification scores can have very different practical consequences when inspection costs, staffing and failure consequences differ.

EquipSense keeps the classification, suggested inspection and approved work order separate. A measured false alarm is a classification error. Estimating how much it costs would require the actual review workflow and operational data. We have neither production cost data nor a comparison of maintenance policies in service.

## What the label supports

[UCI's AI4I 2020 dataset](https://archive.ics.uci.edu/dataset/601/ai4i+2020+predictive+maintenance+dataset) describes a synthetic process with a binary outcome for each observation. We can ask whether an observed combination of readings resembles a row labelled as a failure. Estimating when a physical asset will fail would require asset histories, a prediction horizon, observation times and outcomes observed after the forecast. The demonstrator's calendar instead uses maintenance dates and intervals.

With synthetic data, engineered relationships can closely match the generator. A strong benchmark may reflect recovery of that structure. The [experiment](machine-learning.md) compares raw and derived inputs on matched validation rows. It also checks sensitivity to source order. A deployment study would need additional evaluation on unseen equipment and future time periods.

## Failure prevalence and the review queue

[Saito and Rehmsmeier (2015)](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0118432) explain the usefulness of precision–recall plots for binary tasks with a rare positive class. Even a small false-positive rate can produce many false alarms if routine observations greatly outnumber failures. Precision estimates the fraction of flagged observations that are true failures. Recall estimates the fraction of failures caught. Both matter to someone deciding which observations to review.

The [scikit-learn threshold guide](https://scikit-learn.org/stable/modules/classification_threshold.html) separates learning a score from deciding when to act. We use a precision floor and then prioritize recall with F2 on a dedicated validation set. That floor is an illustrative design choice. A site-specific policy would require inspection capacity, consequences of missed failures and an estimate of class prevalence at that site.

## Explanation and human review

[Phillips et al., NISTIR 8312 (2021)](https://www.nist.gov/publications/four-principles-explainable-artificial-intelligence) emphasize explanations that people can understand, fidelity to the system's operation and recognition of knowledge limits. EquipSense exposes three different kinds of evidence.

- **Across a sample**, [permutation importance](https://scikit-learn.org/stable/modules/permutation_importance.html) measures the drop in average precision after shuffling each raw input. Substitutable or correlated measurements complicate interpretation.
- **For a reading**, replacing one measurement with the training median shows the change in the model score with other inputs fixed. The comparison may describe an operating combination rarely seen in practice.
- **For a suggested inspection**, a diagnostic rule identifies the condition and evidence. A human can inspect that rule independently of the classifier.

None of these methods establishes a mechanical root cause. The recommendations are for a simulated review workflow and do not authorize operating or repairing machinery.
